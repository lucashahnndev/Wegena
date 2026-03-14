#!/bin/bash

# Wegena Launcher
echo "🚀 Starting Wegena Engine..."

# Check if venv exists
if [ ! -d "venv" ]; then
    echo "📦 Virtual environment not found. Creating one..."
    python3 -m venv venv
    ./venv/bin/pip install -r requirements.txt
fi

# Activate venv and run
echo "🌐 Launching Wegena API..."
source venv/bin/activate
python3 server/server_fastapi.py
