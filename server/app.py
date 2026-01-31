from flask import Flask, render_template
from flask_socketio import SocketIO, emit
import random

app = Flask(__name__)
socketio = SocketIO(app, cors_allowed_origins="*")

players = {}

@app.route("/")
def index():
    return render_template("index.html")

@socketio.on("join")
def handle_join(data):
    sid = data["sid"]
    players[sid] = [random.randint(1,6) for _ in range(5)]
    emit("state", players, broadcast=True)

@socketio.on("roll")
def handle_roll(data):
    sid = data["sid"]
    players[sid] = [random.randint(1,6) for _ in range(5)]
    emit("state", players, broadcast=True)

if __name__ == "__main__":
    socketio.run(app, host="0.0.0.0", port=5000)