import requests


def ping():
    return requests.get("/api/py/users/1")
