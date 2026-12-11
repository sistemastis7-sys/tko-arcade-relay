const http = require("http");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = process.env.PORT || 10000;

const server = http.createServer((req, res) => {
    if (req.url === "/health" || req.url === "/") {
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("TKO Arcade Relay OK");
        return;
    }
    res.writeHead(404);
    res.end("Not found");
});

const wss = new WebSocketServer({ server, perMessageDeflate: false });
const rooms = new Map(); // code -> { code, hostWs, guestWs }

function generateCode() {
    let code;
    do {
        code = String(Math.floor(1000 + Math.random() * 9000));
    } while (rooms.has(code));
    return code;
}

wss.on("connection", (ws) => {
    ws.roomCode = null;
    ws.role = null;

    ws.on("message", (data, isBinary) => {
        if (isBinary) {
            const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
            if (!room) return;
            const target = ws.role === "host" ? room.guestWs : room.hostWs;
            if (target && target.readyState === WebSocket.OPEN) {
                target.send(data, { binary: true });
            }
            return;
        }

        try {
            const msg = JSON.parse(data.toString("utf8"));

            if (msg.type === "create-room") {
                const code = generateCode();
                rooms.set(code, { code, hostWs: ws, guestWs: null });
                ws.roomCode = code;
                ws.role = "host";
                ws.send(JSON.stringify({ type: "room-created", code }));
            } else if (msg.type === "join-room") {
                const code = String(msg.code || "").trim();
                const room = rooms.get(code);
                if (!room) {
                    ws.send(JSON.stringify({ type: "join-error", error: "Código de sala no encontrado." }));
                    return;
                }
                if (room.guestWs && room.guestWs.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ type: "join-error", error: "La sala ya está llena (2/2)." }));
                    return;
                }
                room.guestWs = ws;
                ws.roomCode = code;
                ws.role = "guest";
                ws.send(JSON.stringify({ type: "joined-ok", code }));
                if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
                    room.hostWs.send(JSON.stringify({ type: "guest-joined", code }));
                }
            } else if (msg.type === "mirror-join" || msg.type === "p2-input" || msg.type === "webrtc-signal") {
                const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
                if (!room) return;
                const target = ws.role === "host" ? room.guestWs : room.hostWs;
                if (target && target.readyState === WebSocket.OPEN) {
                    target.send(data.toString("utf8"));
                }
            }
        } catch (_) {}
    });

    ws.on("close", () => {
        if (!ws.roomCode) return;
        const room = rooms.get(ws.roomCode);
        if (!room) return;
        if (ws.role === "host") {
            if (room.guestWs && room.guestWs.readyState === WebSocket.OPEN) {
                room.guestWs.send(JSON.stringify({ type: "room-closed" }));
            }
            rooms.delete(ws.roomCode);
        } else if (ws.role === "guest") {
            room.guestWs = null;
            if (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) {
                room.hostWs.send(JSON.stringify({ type: "guest-left" }));
            }
        }
    });
});

server.listen(PORT, "0.0.0.0", () => {
    console.log(`TKO Arcade Relay escuchando en puerto ${PORT}`);
});
