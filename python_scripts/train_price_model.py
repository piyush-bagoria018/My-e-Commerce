import json
import os
import pickle
import numpy as np
import pandas as pd
from dotenv import load_dotenv
from pymongo import MongoClient
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import precision_score, recall_score, roc_auc_score, f1_score

load_dotenv()

client = MongoClient(os.getenv("MONGODB_URL"))
db = client["ConnectDB"]
products_collection = db["products"]

FEATURE_COLUMNS = [
    "price_vs_average",
    "price_vs_low",
    "price_vs_high",
    "trend",
    "volatility",
]


def safe_float(value, default=0.0):
    try:
        return float(value)
    except (TypeError, ValueError):
        return float(default)


def percent_diff(current_value, base_value):
    base = max(abs(base_value), 1.0)
    return ((current_value - base_value) / base) * 100.0


def build_feature_row(previous_prices, current_price):
    history_window = previous_prices[-7:] if previous_prices else [current_price]

    average_price = sum(history_window) / len(history_window)
    min_price = min(history_window)
    max_price = max(history_window)

    if len(history_window) >= 3:
        trend = history_window[-1] - history_window[-3]
    else:
        trend = 0.0

    volatility = float(np.std(history_window)) if len(history_window) >= 2 else 0.0

    return {
        "price_vs_average": percent_diff(current_price, average_price),
        "price_vs_low": percent_diff(current_price, min_price),
        "price_vs_high": percent_diff(current_price, max_price),
        "trend": trend,
        "volatility": volatility,
    }


def fetch_training_data():
    """Build chronologically ordered training rows (no future leakage)."""
    products = products_collection.find({}, {"priceHistory": 1})
    rows = []

    for product in products:
        price_history = product.get("priceHistory", [])
        if len(price_history) > 2:
            sorted_entries = sorted(
                price_history,
                key=lambda entry: str(entry.get("date", "")),
            )
            normalized_history = [
                safe_float(entry.get("price")) for entry in sorted_entries
            ]

            for i in range(1, len(normalized_history) - 1):
                current_price = normalized_history[i]
                next_price = normalized_history[i + 1]
                previous_prices = normalized_history[:i]

                row = build_feature_row(previous_prices, current_price)
                row["drop_chance"] = 1 if next_price < current_price else 0
                row["event_date"] = str(sorted_entries[i].get("date", ""))
                rows.append(row)

    df = pd.DataFrame(rows)
    if not df.empty:
        df = df.sort_values("event_date").reset_index(drop=True)
    return df


if __name__ == "__main__":
    df = fetch_training_data()
    if df.empty or len(df) < 10:
        raise ValueError("Not enough price history data to train the model.")

    # Chronological 80/20 split prevents temporal data leakage
    split_idx = int(len(df) * 0.8)
    train_df = df.iloc[:split_idx]
    test_df = df.iloc[split_idx:]

    X_train, y_train = train_df[FEATURE_COLUMNS], train_df["drop_chance"]
    X_test, y_test = test_df[FEATURE_COLUMNS], test_df["drop_chance"]

    model = LogisticRegression(max_iter=1000, class_weight="balanced")
    model.fit(X_train, y_train)

    y_pred = model.predict(X_test)
    y_proba = model.predict_proba(X_test)[:, 1]

    metrics = {
        "train_samples": int(len(train_df)),
        "test_samples": int(len(test_df)),
        "precision": round(float(precision_score(y_test, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_test, y_pred, zero_division=0)), 4),
        "f1": round(float(f1_score(y_test, y_pred, zero_division=0)), 4),
        "roc_auc": round(
            float(roc_auc_score(y_test, y_proba)) if len(set(y_test)) > 1 else 0.0,
            4,
        ),
    }

    script_dir = os.path.dirname(os.path.abspath(__file__))
    model_path = os.path.join(script_dir, "price_drop_model.pkl")
    weights_path = os.path.join(script_dir, "price_drop_weights.json")

    with open(model_path, "wb") as file:
        pickle.dump(model, file)

    # Export portable linear weights so Node.js can run <2ms inference without spawning Python
    with open(weights_path, "w", encoding="utf-8") as file:
        json.dump(
            {
                "features": FEATURE_COLUMNS,
                "coef": [float(c) for c in model.coef_[0]],
                "intercept": float(model.intercept_[0]),
                "metrics": metrics,
            },
            file,
            indent=2,
        )

    print("Model trained with chronological split:", json.dumps(metrics))
