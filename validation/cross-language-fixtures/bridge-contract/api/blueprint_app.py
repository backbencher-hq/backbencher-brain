# Flask Blueprint with url_prefix: the route's contract key is the COMPOSED path
# (`POST /api/orders`), not the unprefixed `/orders`.
from flask import Blueprint

bp = Blueprint("bp", __name__, url_prefix="/api")


@bp.route("/orders", methods=["POST"])
def create_order():
    return {"ok": True}
