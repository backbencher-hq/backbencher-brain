from flask import Flask, jsonify

app = Flask(__name__)

@app.route('/api/a')
def get_a():
    return jsonify({'a': 1})

@app.route('/api/b')
def get_b():
    return jsonify({'b': 2})

@app.route('/api/items')
def list_items():
    return jsonify([])

@app.route('/api/users/<int:uid>')
def get_user(uid):
    return jsonify({'id': uid})
