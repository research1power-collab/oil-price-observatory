"""Issue a next-calendar-month WTI outlook from the validated EIA fetch batch."""

import datetime as dt
import hashlib
import json
import os
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd
import xgboost as xgb

from fetch_public import SOURCES, STATE, TPE, check_monthly_against_daily, eia_series


INPUTS = ("wti_daily", "brent_daily", "wti_monthly")
MODEL_VERSION = "wti-spot-xgb-v1"
TRAIN_MONTHS = 120
CALIBRATION_MONTHS = 60
TEST_START = pd.Period("2014-01", "M")
PARAMETERS = {
    "objective": "reg:squarederror", "tree_method": "hist", "max_depth": 2,
    "eta": 0.03, "min_child_weight": 5, "nthread": 1, "seed": 27,
}


class SourceWaiting(ValueError):
    """A validated new issue cannot be formed from the current source batch."""


def timestamp(value):
    date = dt.datetime.fromisoformat(value)
    if date.utcoffset() is None:
        raise ValueError("來源未標示時區")
    return date.astimezone(TPE)


def read_inputs(state, log, now):
    checks = [log[key]["tried_at"] for key in INPUTS]
    if len(set(checks)) != 1:
        raise SourceWaiting("三個行情來源正在更新，沿用最近一期展望。")
    checked = timestamp(checks[0])
    if checked > now or now - checked > dt.timedelta(hours=36):
        raise SourceWaiting("資料取得時間待確認，沿用最近一期展望。")
    series = {}
    digest = hashlib.sha256(MODEL_VERSION.encode())
    for key in INPUTS:
        entry = log[key]
        if entry.get("error") or entry["ok_at"] != checks[0]:
            raise SourceWaiting("本次未能完整取得原油行情，沿用最近一期展望。")
        spec = SOURCES[key]
        raw = (state / "raw" / spec["file"]).read_bytes()
        if hashlib.sha256(raw).hexdigest() != entry["sha256"]:
            raise SourceWaiting("來源快照核對中，沿用最近一期展望。")
        values = eia_series(raw, spec, checked.date())
        series[key] = values
        # Spreadsheet metadata can change while every quoted observation is identical.
        digest.update(key.encode())
        digest.update(values.to_csv(header=False, date_format="%Y-%m-%d",
                                    float_format="%.8f", lineterminator="\n").encode())
    wti, brent, monthly = [series[key] for key in INPUTS]
    check_monthly_against_daily(monthly, wti)
    monthly.index = monthly.index.to_period("M")
    return wti, brent, monthly, checked, digest.hexdigest()


def feature_row(wti, spread, origin, wti_lag, spread_lag):
    wti_cutoff = origin - pd.Timedelta(days=wti_lag)
    spread_cutoff = origin - pd.Timedelta(days=spread_lag)
    w = wti.loc[:wti_cutoff].tail(61)
    s = spread.loc[:spread_cutoff].tail(21)
    if len(w) != 61 or len(s) != 21:
        return None
    if max((wti_cutoff - w.index[-1]).days, (spread_cutoff - s.index[-1]).days) > 10:
        return None
    spot = float(w.iloc[-1])
    features = [spot - w.iloc[-6], spot - w.iloc[-21], spot - w.iloc[-61],
                spot - w.tail(20).mean(), w.diff().tail(20).std(),
                s.iloc[-1], s.iloc[-1] - s.iloc[0]]
    return {"spot": spot, "features": features, "wti_date": str(w.index[-1].date()),
            "spread_date": str(s.index[-1].date()), "origin_date": str(origin.date())}


def predict(rows, known, row):
    train = np.asarray([rows[m]["features"] for m in known])
    changes = [rows[m]["actual"] - rows[m]["spot"] for m in known]
    model = xgb.train(PARAMETERS, xgb.DMatrix(train, label=changes, nthread=1),
                      num_boost_round=80)
    change = model.predict(xgb.DMatrix(np.asarray([row["features"]]), nthread=1))[0]
    errors = np.abs(changes[-CALIBRATION_MONTHS:])
    width = float(np.quantile(errors, 0.8, method="higher"))
    return {"spot": round(row["spot"], 2), "xgb": round(row["spot"] + float(change), 2),
            "low": round(row["spot"] - width, 2), "high": round(row["spot"] + width, 2),
            "training_through": str(known[-1]), "calibration_n": len(errors)}


def evaluate(results):
    summary = {"n": len(results), "start": results[0]["target_month"],
               "end": results[-1]["target_month"]}
    for key in ("spot", "xgb"):
        errors = np.array([r[key] - r["actual"] for r in results])
        summary[key + "_mae"] = round(float(np.abs(errors).mean()), 4)
        summary[key + "_rmse"] = round(float(np.sqrt(np.mean(errors ** 2))), 4)
    return summary


def make_issue(wti, brent, monthly, now, checked, input_digest, previous):
    today = pd.Timestamp(now.date())
    target = today.to_period("M") + 1
    spread = (brent - wti).dropna()
    wti_lag = (today - wti.index[-1]).days
    spread_lag = (today - spread.index[-1]).days
    last_month = monthly.index[-1]
    label_lag = target.ordinal - last_month.ordinal
    if max(spread_lag, wti_lag) > 10 or not 2 <= label_lag <= 4:
        raise SourceWaiting("尚待近期日價或完整月均價，沿用最近一期展望。")
    if checked.date() != now.date() and checked.strftime("%Y-%m") != now.strftime("%Y-%m"):
        raise SourceWaiting("新月份行情尚待確認，沿用最近一期展望。")
    sources = {"wti_date": str(wti.index[-1].date()), "brent_date": str(brent.index[-1].date()),
               "monthly_through": str(last_month), "checked_at": checked.isoformat(),
               "last_success_at": checked.isoformat()}
    # The same target and same observations cannot generate another published vintage.
    issue_id = str(target) + "-" + input_digest
    if (previous and previous["latest"]["target_month"] == str(target)
            and previous["latest"]["input_digest"] == input_digest):
        return {**previous, "status": "current", "status_detail": "",
                "updated_at": max(previous["latest"]["issued_at"], sources["checked_at"]),
                "sources": sources}
    if previous and any(r["id"] == issue_id for r in previous["issued"]):
        # An official source can restore the exact values of an earlier correction.
        # This is a new revision of today's outlook, not an edit of the older record.
        issue_id += "-" + checked.strftime("%Y%m%d%H%M%S")
    rows = {}
    for month, price in monthly.items():
        origin_month = month - 1
        origin = pd.Timestamp(origin_month.year, origin_month.month,
                              min(today.day, origin_month.days_in_month))
        row = feature_row(wti, spread, origin, wti_lag, spread_lag)
        if row:
            rows[month] = {**row, "actual": float(price)}
    available = list(rows)
    if len(available) < TRAIN_MONTHS:
        raise SourceWaiting("可用的完整歷史月份不足，沿用最近一期展望。")
    backtest = []
    for month in available:
        if month < TEST_START:
            continue
        # Replay the same point in the preceding month and the same observed
        # release lags; only labels that could already be known enter fitting.
        known = [m for m in available if m <= month - label_lag][-TRAIN_MONTHS:]
        if len(known) != TRAIN_MONTHS:
            continue
        row = rows[month]
        fitted = predict(rows, known, row)
        backtest.append({**fitted, "target_month": str(month), "actual": row["actual"],
                         "origin_date": row["origin_date"], "wti_date": row["wti_date"],
                         "spread_date": row["spread_date"]})
    if not backtest:
        raise SourceWaiting("可用的歷史比較期間不足，沿用最近一期展望。")
    live = feature_row(wti, spread, today, wti_lag, spread_lag)
    if not live:
        raise SourceWaiting("兩種原油的同期行情不足，沿用最近一期展望。")
    latest = {**predict(rows, available[-TRAIN_MONTHS:], live), "id": issue_id,
              "issued_at": now.isoformat(), "target_month": str(target),
              "wti_date": sources["wti_date"], "brent_date": sources["brent_date"],
              "spread_date": live["spread_date"], "reference_month": str(last_month),
              "reference_price": float(monthly.iloc[-1]),
              "midpoint_change": round(live["spot"] - float(monthly.iloc[-1]), 2),
              "input_digest": input_digest, "model_version": MODEL_VERSION}
    history = list(previous["issued"]) if previous else []
    return {"schema_version": 1, "status": "current", "status_detail": "",
            "updated_at": now.isoformat(), "latest": latest, "issued": [*history, latest],
            "sources": sources, "scores": evaluate(backtest), "backtest": backtest,
            "actuals": {str(month): float(price) for month, price in monthly.items()}}


def write_atomic(path, payload):
    contents = (json.dumps(payload, ensure_ascii=False, allow_nan=False,
                           separators=(",", ":")) + "\n").encode()
    if path.is_file() and path.read_bytes() == contents:
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        name = temp.name
        try:
            temp.write(contents)
            temp.flush()
            os.fsync(temp.fileno())
        except BaseException:
            temp.close()
            os.unlink(name)
            raise
    try:
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def update(state, now):
    now = now.astimezone(TPE).replace(microsecond=0)
    path = state / "forecast.json"
    previous = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
    if previous:
        history = previous["issued"]
        ids = [row["id"] for row in history]
        times = [timestamp(row["issued_at"]) for row in history]
        if (previous["schema_version"] != 1 or not history or history[-1] != previous["latest"]
                or len(set(ids)) != len(ids) or times != sorted(times) or times[-1] > now):
            raise ValueError("既有發布紀錄異常，停止覆寫")
    checked_at = None
    try:
        log = json.loads((state / "fetch_log.json").read_text(encoding="utf-8"))
        checked_at = max(timestamp(log[key]["tried_at"]) for key in INPUTS)
        wti, brent, monthly, checked, digest = read_inputs(state, log, now)
        if previous and (checked < timestamp(previous["sources"]["checked_at"])
                         or str(wti.index[-1].date()) < previous["latest"]["wti_date"]
                         or str(brent.index[-1].date()) < previous["latest"]["brent_date"]
                         or str(monthly.index[-1]) < previous["latest"]["reference_month"]):
            raise SourceWaiting("來源批次時間或行情日期早於先前紀錄，沿用最近一期展望。")
        result = make_issue(wti, brent, monthly, now, checked, digest, previous)
    except (OSError, ValueError, KeyError, IndexError) as exc:
        if not previous:
            raise
        safe_message = str(exc) if isinstance(exc, SourceWaiting) else "來源資料核對中，沿用最近一期展望。"
        # A failed check did not issue a forecast; keep its time separate.
        attempt = checked_at if checked_at and checked_at <= now else now
        stamp = max(timestamp(previous["updated_at"]), attempt).isoformat()
        sources = dict(previous["sources"])
        sources["last_success_at"] = sources.get("last_success_at", sources["checked_at"])
        sources["checked_at"] = max(timestamp(sources["checked_at"]), attempt).isoformat()
        result = {**previous, "status": "retained", "status_detail": safe_message,
                  "updated_at": stamp, "sources": sources}
    write_atomic(path, result)
    return result


if __name__ == "__main__":
    report = update(STATE, dt.datetime.now(TPE))
    print(report["status"], report["latest"]["target_month"], report["latest"]["issued_at"])
