from flask import Flask

app = Flask(__name__)


@app.route("/api/py/users/<int:uid>", methods=["GET"])
def get_user(uid):
    return {"id": uid}


@app.route("/api/py/orders", methods=["POST"])
def create_order():
    return {"ok": True}
