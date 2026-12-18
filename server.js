
const express = require("express");
const cors = require("cors");
const { rateLimit } = require("express-rate-limit");

const app = express();

app.set("trust proxy", 1);

// CORS
app.use(cors({
    origin: [
        "https://hoppscotch.io"
    ],
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"]
}));

// Leitura dos dados
app.use(express.json({ limit: "10kb" }));
app.use(express.text({
    type: "text/plain",
    limit: "10kb"
}));
app.use(express.urlencoded({
    extended: false,
    limit: "10kb"
}));

// Limite de requisições
const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false
});

// Página inicial
app.get("/", (req, res) => {
    res.json({
        name: "Drip Security",
        status: "online",
        version: "1.1.0"
    });
});

// Relatórios
app.post("/report", limiter, async (req, res) => {
    try {
        const webhook = process.env.WEBHOOK_URL;

        if (!webhook) {
            return res.status(500).json({
                error: "Webhook não configurado"
            });
        }

        // Aceita JSON enviado como texto
        let body = req.body;

        if (typeof body === "string") {
            try {
                body = JSON.parse(body);
            } catch {
                return res.status(400).json({
                    error: "JSON inválido"
                });
            }
        }

        if (
            !body ||
            typeof body !== "object" ||
            Array.isArray(body)
        ) {
            return res.status(400).json({
                error: "Corpo JSON ausente ou inválido"
            });
        }

        const username = body.username;
        const userId = body.userId;
        const placeId = body.placeId;
        const gameName = body.gameName;

        // Validação
        if (
            typeof username !== "string" ||
            !username.trim() ||
            username.length > 50
        ) {
            return res.status(400).json({
                error: "Dados inválidos: username"
            });
        }

        // IDs podem ser números ou strings
        const validId = (value) =>
            (typeof value === "string" ||
             typeof value === "number") &&
            String(value).length > 0 &&
            String(value).length <= 30;

        if (!validId(userId)) {
            return res.status(400).json({
                error: "Dados inválidos: userId"
            });
        }

        if (!validId(placeId)) {
            return res.status(400).json({
                error: "Dados inválidos: placeId"
            });
        }

        if (
            typeof gameName !== "string" ||
            !gameName.trim() ||
            gameName.length > 100
        ) {
            return res.status(400).json({
                error: "Dados inválidos: gameName"
            });
        }

        // Envio ao Discord
        const discordResponse = await fetch(webhook, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                allowed_mentions: {
                    parse: []
                },
                embeds: [{
                    title: "Drip Client | Execution Report",
                    color: 0x8B0000,
                    fields: [
                        {
                            name: "Player",
                            value: username
                        },
                        {
                            name: "User ID",
                            value: String(userId)
                        },
                        {
                            name: "Experience",
                            value: gameName
                        },
                        {
                            name: "Place ID",
                            value: String(placeId)
                        }
                    ],
                    footer: {
                        text: "Drip Security"
                    },
                    timestamp: new Date().toISOString()
                }]
            })
        });

        if (!discordResponse.ok) {
            console.error(
                "Discord status:",
                discordResponse.status
            );

            return res.status(502).json({
                error: "Falha ao enviar relatório"
            });
        }

        return res.json({
            success: true,
            message: "Relatório enviado"
        });

    } catch (error) {
        console.error("Report error:", error.message);

        return res.status(500).json({
            error: "Erro interno"
        });
    }
});

// Erros de JSON
app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400) {
        return res.status(400).json({
            error: "JSON inválido"
        });
    }

    console.error("Server error:", err.message);

    return res.status(500).json({
        error: "Erro interno"
    });
});

// Inicialização
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(
        `Drip Security online na porta ${PORT}`
    );
});
