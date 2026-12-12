import os

from aiohttp import web
import socketio

CORS_ALLOWED_ORIGINS = [
    "http://localhost:5000", "http://localhost:8080"
]

sio = socketio.AsyncServer(cors_allowed_origins=["http://localhost:5000", "http://localhost:8080","http://127.0.0.1", "*"])
app = web.Application()
sio.attach(app)

async def index(request):
    """Serve the client-side application."""
    with open('index.html') as f:
        return web.Response(text=f.read(), content_type='text/html')

@sio.event
def connect(sid, environ):
    print("connect ", sid)

@sio.event
async def chat_message(sid, data):
    print("message ", data)

@sio.event
def disconnect(sid):
    print('disconnect ', sid)

app.router.add_static('/static', 'static')
app.router.add_get('/', index)

if __name__ == '__main__':
    web.run_app(app)
