# WhatsApp Scheduler

A production-ready WhatsApp scheduling system built with **Baileys v7**, featuring a secure admin panel, real-time QR code display via WebSocket, message queue, scheduling system, and REST API.

## Features

- **Baileys v7 Integration** - Latest WhatsApp Web API with LID support
- **Real-time Session Management** - WebSocket-based QR code display and connection status
- **Robust Retry System** - Automatic reconnection with exponential backoff
- **Message Queue** - SQLite-backed reliable message delivery
- **Scheduled Messages** - Schedule messages for future delivery
- **Secure Admin Panel** - Modern UI with TailwindCSS, DaisyUI, and Alpine.js
- **REST API** - External integration with API key authentication
- **Telegram Notifications** - Get notified of connection issues
- **Security First** - Helmet, CORS, rate limiting, input validation

## Quick Start

### Prerequisites

- Node.js 18+
- npm or yarn

### Installation

```bash
# Clone the repository
git clone https://github.com/yourusername/wa-scheduler.git
cd wa-scheduler

# Install dependencies
npm install

# Copy environment file
cp .env.example .env

# Edit .env with your settings
nano .env

# Start the application
npm start
```

### Default Credentials

- **Username**: `admin`
- **Password**: `admin123` (change this immediately!)

## Configuration

Edit the `.env` file to configure your instance:

```env
# Server
PORT=3000
NODE_ENV=production

# Security (CHANGE THESE!)
JWT_SECRET=your-secure-jwt-secret-at-least-32-chars
API_KEY=your-api-key-for-external-access
SESSION_SECRET=your-session-secret-at-least-32-chars

# Admin
ADMIN_USERNAME=admin
ADMIN_PASSWORD=your-secure-password

# Telegram Notifications (optional)
TELEGRAM_ENABLED=true
TELEGRAM_BOT_TOKEN=your-bot-token
TELEGRAM_CHAT_ID=your-chat-id
```

## Usage

### Admin Panel

Access the admin panel at `http://localhost:3000`:

1. **Session Management** - Connect WhatsApp by scanning QR code
2. **Compose Messages** - Send text, images, videos, or audio
3. **Message Queue** - View and manage queued messages
4. **Scheduled Messages** - View upcoming scheduled messages
5. **API Keys** - Create and manage API keys for external access

### REST API

Send messages via the REST API:

```bash
# Send a text message
curl -X POST http://localhost:3000/api/v1/send \
  -H "x-api-key: your-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "jid": "1234567890",
    "type": "text",
    "text": "Hello from the API!"
  }'

# Schedule a message
curl -X POST http://localhost:3000/api/v1/send \
  -H "x-api-key: your-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "jid": "1234567890",
    "type": "text",
    "text": "This is a scheduled message",
    "schedule_at": "2024-12-25T10:00:00Z"
  }'

# Check job status
curl http://localhost:3000/api/v1/jobs/job-uuid \
  -H "x-api-key: your-api-key"
```

### API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/status` | Get WhatsApp connection status |
| POST | `/api/v1/send` | Send or schedule a message |
| GET | `/api/v1/jobs` | List all jobs |
| GET | `/api/v1/jobs/:id` | Get job details |
| DELETE | `/api/v1/jobs/:id` | Cancel a job |
| GET | `/api/v1/queue/stats` | Get queue statistics |
| POST | `/api/v1/check` | Check if number is on WhatsApp |

## Project Structure

```
wa-scheduler/
├── src/
│   ├── index.js              # Application entry point
│   ├── lib/
│   │   ├── config.js         # Configuration management
│   │   └── logger.js         # Logging utility
│   ├── database/
│   │   └── index.js          # SQLite database & migrations
│   ├── services/
│   │   ├── whatsapp.js       # Baileys v7 WhatsApp service
│   │   ├── queue.js          # Message queue system
│   │   ├── scheduler.js      # Scheduled message worker
│   │   ├── retry.js          # Connection retry logic
│   │   ├── telegram.js       # Telegram notifications
│   │   └── auth.js           # Authentication service
│   ├── middleware/
│   │   ├── auth.js           # Auth middleware
│   │   └── validation.js     # Input validation
│   ├── routes/
│   │   ├── api.js            # REST API routes
│   │   ├── auth.js           # Authentication routes
│   │   ├── dashboard.js      # Dashboard routes
│   │   └── session.js        # Session management routes
│   ├── websocket/
│   │   └── index.js          # WebSocket server
│   ├── views/                # EJS templates
│   └── public/               # Static assets
├── data/                     # Database and sessions (gitignored)
├── uploads/                  # Media uploads (gitignored)
├── .env.example              # Environment template
├── package.json
└── README.md
```

## Retry Connection Logic

The system implements a robust retry mechanism:

1. **Maximum 5 attempts** before giving up
2. **Exponential backoff**: 0s → 5s → 10s → 15s → 20s
3. **Immediate stop** on "logged out" errors
4. **Telegram notification** on max retries or logout

## Security Features

- **Argon2** password hashing
- **JWT** authentication with HTTP-only cookies
- **Rate limiting** on all endpoints
- **Brute force protection** on login
- **Input validation** using Zod
- **Helmet** security headers
- **CORS** protection
- **File upload validation** (MIME type and size)

## Development

```bash
# Run in development mode with auto-reload
npm run dev

# Run tests
npm test

# Build CSS (if customizing)
npm run build:css
```

## Troubleshooting

### QR Code not appearing
- Check if the session folder exists and has proper permissions
- Ensure port is not blocked by firewall
- Check browser console for WebSocket errors

### Messages not sending
- Verify WhatsApp session is connected (green status)
- Check queue for failed jobs and error messages
- Ensure JID format is correct (phone number without + or spaces)

### Connection keeps dropping
- Check internet stability
- Verify no other WhatsApp Web sessions are active
- Check logs for specific error messages

## License

MIT License - see [LICENSE](LICENSE) for details.

## Disclaimer

This project is not affiliated with WhatsApp. Use responsibly and in compliance with WhatsApp's Terms of Service. Do not use for spam or any malicious purposes.
