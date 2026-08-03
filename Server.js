const express = require('express');
const WebSocket = require('ws');
const http = require('http');
const axios = require('axios');
const cors = require('cors');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// ============================================================
// 1. НАСТРОЙКИ
// ============================================================
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// ============================================================
// 2. WEB SOCKET
// ============================================================
const clients = new Map();

wss.on('connection', (ws, req) => {
    const clientId = Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    clients.set(clientId, ws);
    console.log(`🟢 Клиент ${clientId} подключён (${wss.clients.size} всего)`);

    ws.on('message', async (message) => {
        try {
            const data = JSON.parse(message);
            console.log(`📩 [${clientId}] ${data.type || 'unknown'}`);

            switch (data.type) {
                case 'ping':
                    ws.send(JSON.stringify({
                        type: 'pong',
                        time: Date.now(),
                        clientId: clientId
                    }));
                    break;

                case 'fetch':
                    await handleFetch(ws, data, clientId);
                    break;

                case 'getIP':
                    await handleGetIP(ws, data, clientId);
                    break;

                case 'status':
                    ws.send(JSON.stringify({
                        type: 'status',
                        clients: wss.clients.size,
                        connected: true,
                        serverTime: new Date().toISOString()
                    }));
                    break;

                default:
                    ws.send(JSON.stringify({
                        type: 'error',
                        id: data.id,
                        message: `Неизвестный тип запроса: ${data.type}`
                    }));
            }

        } catch (error) {
            console.error(`❌ [${clientId}] Ошибка:`, error.message);
            ws.send(JSON.stringify({
                type: 'error',
                id: data?.id,
                message: error.message || 'Ошибка обработки запроса'
            }));
        }
    });

    ws.on('close', () => {
        clients.delete(clientId);
        console.log(`🔴 Клиент ${clientId} отключён (${wss.clients.size} осталось)`);
    });

    ws.on('error', (error) => {
        console.error(`⚠️ [${clientId}] Ошибка WebSocket:`, error.message);
    });

    // Приветствие
    ws.send(JSON.stringify({
        type: 'welcome',
        clientId: clientId,
        message: '✅ Подключено к прокси-серверу',
        timestamp: new Date().toISOString()
    }));
});

// ============================================================
// 3. ОБРАБОТЧИКИ ЗАПРОСОВ
// ============================================================
async function handleFetch(ws, data, clientId) {
    const { id, url, method = 'GET', headers = {}, body = null } = data;

    if (!url) {
        ws.send(JSON.stringify({
            type: 'error',
            id: id,
            message: 'URL обязателен'
        }));
        return;
    }

    try {
        console.log(`📡 [${clientId}] ${method} ${url}`);

        const response = await axios({
            method: method,
            url: url,
            headers: headers,
            data: body,
            timeout: 30000,
            validateStatus: () => true // Не выбрасывать ошибку на любой статус
        });

        ws.send(JSON.stringify({
            type: 'response',
            id: id,
            data: response.data,
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
            fromProxy: true
        }));

    } catch (error) {
        console.error(`❌ [${clientId}] Ошибка запроса:`, error.message);
        ws.send(JSON.stringify({
            type: 'error',
            id: id,
            message: error.message || 'Ошибка запроса',
            fromProxy: true
        }));
    }
}

async function handleGetIP(ws, data, clientId) {
    try {
        const response = await axios.get('https://api.ipify.org?format=json', {
            timeout: 10000
        });
        ws.send(JSON.stringify({
            type: 'ip',
            id: data.id,
            ip: response.data.ip,
            fromProxy: true
        }));
    } catch (error) {
        ws.send(JSON.stringify({
            type: 'error',
            id: data.id,
            message: 'Не удалось получить IP'
        }));
    }
}

// ============================================================
// 4. HTTP API
// ============================================================
app.get('/api/status', (req, res) => {
    res.json({
        status: 'running',
        clients: wss.clients.size,
        uptime: process.uptime(),
        timestamp: new Date().toISOString()
    });
});

app.get('/api/ip', async (req, res) => {
    try {
        const response = await axios.get('https://api.ipify.org?format=json');
        res.json({ ip: response.data.ip });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/test', (req, res) => {
    res.json({
        message: '✅ Прокси-сервер работает',
        timestamp: new Date().toISOString(),
        headers: req.headers
    });
});

// ============================================================
// 5. ЗАПУСК
// ============================================================
const PORT = process.env.PORT || 8080;
server.listen(PORT, '0.0.0.0', () => {
    console.log('═══════════════════════════════════════');
    console.log('🚀 ПРОКСИ-СЕРВЕР ЗАПУЩЕН');
    console.log('═══════════════════════════════════════');
    console.log(`📡 WebSocket: ws://localhost:${PORT}`);
    console.log(`🌐 HTTP:      http://localhost:${PORT}`);
    console.log(`🔄 API:       http://localhost:${PORT}/api/status`);
    console.log(`📋 Клиентов:  ${wss.clients.size}`);
    console.log('═══════════════════════════════════════');
});