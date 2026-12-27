from flask import Flask

app = Flask(__name__)

@app.route('/api/users/<int:uid>', methods=['GET'])
def get_user(uid):
    return {'id': uid}
