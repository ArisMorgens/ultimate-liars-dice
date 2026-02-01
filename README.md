# Liar's Dice

A web-based Liar's Dice game implementation.

## Setup Instructions

### 1. Clone the Repository

```bash
git clone <repository-url>
cd liars-dice
```

### 2. Create a Virtual Environment

```bash
python -m venv .venv
```

### 3. Activate the Virtual Environment

```bash
source .venv/bin/activate
```

### 4. Install Requirements

```bash
pip install -r server/requirements.txt
```

### 5. Run the Application

```bash
python server/app.py
```

The application will start running on `http://localhost:5000`

### 6. Share Your Game (Optional)

To share your game with others using ngrok:

```bash
ngrok http 5000
```

Ngrok will provide you with a public URL that you can share with other players.
