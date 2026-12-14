#!/bin/sh
# Every deploy runs this first. For now: make sure every Python file compiles.
set -e
python3 -m compileall -q server.py app
echo "python files compile"
