import requests


def fetch_users():
    return requests.get("/api/users")


def create_order(payload):
    return requests.post("/api/orders", json=payload)
