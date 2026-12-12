import os

from aiohttp import web
import socketio

PORT = int(os.environ.get("PORT", 8080))

# Comma-separated list, or "*" to allow any origin. "*" only works as a bare string, not inside a list.
_origins = os.environ.get("CORS_ALLOWED_ORIGINS")
CORS_ALLOWED_ORIGINS = (
    "*" if _origins == "*"
    else _origins.split(",") if _origins
    else [f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"]
)

sio = socketio.AsyncServer(async_mode="aiohttp", cors_allowed_origins=CORS_ALLOWED_ORIGINS)
app = web.Application()
sio.attach(app)

async def index(request):
    """Serve the client-side application."""
    with open('index.html') as f:
        return web.Response(text=f.read(), content_type='text/html')

@sio.event
def connect(sid, environ, var):
    print("connect ", sid, var)

@sio.event
async def chat_message(sid, data):
    print("message ", data)

@sio.event
def disconnect(sid):
    print('disconnect ', sid)

app.router.add_static('/static', 'static')
app.router.add_get('/', index)

if __name__ == '__main__':
    web.run_app(app, port=PORT)
