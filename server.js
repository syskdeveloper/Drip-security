
const express = require("express");
const cors = require("cors");
const { rateLimit } = require("express-rate-limit");

const app = express();

// Configurações
app.use(cors({
    origin: "https://hoppscotch.io",
    methods: ["GET", "POST"],
    allowedHeaders: ["Content-Type"]
}));

app.use(express.json({ limit: "10kb" }));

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
        version: "1.0.0"
    });
});

// Endpoint de relatórios
app.post("/report", limiter, async (req, res) => {
    try {
        const webhook = process.env.WEBHOOK_URL;

        if (!webhook) {
            return res.status(500).json({
                error: "Webhook não configurado"
            });
        }

        const {
            username,
            userId,
            placeId,
            gameName
        } = req.body || {};

        const fields = [
            ["username", username, 50],
            ["userId", userId, 30],
            ["placeId", placeId, 30],
            ["gameName", gameName, 100]
        ];

        for (const [name, value, max] of fields) {
            if (
                typeof value !== "string" ||
                value.length === 0 ||
                value.length > max
            ) {
                return res.status(400).json({
                    error: "Dados inválidos"
                });
            }
        }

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
                            value: userId
                        },
                        {
                            name: "Experience",
                            value: gameName
                        },
                        {
                            name: "Place ID",
                            value: placeId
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

// Inicialização
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(
        `Drip Security online na porta ${PORT}`
    );
});
