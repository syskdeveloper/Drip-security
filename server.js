const express = require("express");
const cors = require("cors");
const { rateLimit } = require("express-rate-limit");

const app = express();

app.set("trust proxy", 1);

app.use(cors({
    origin: ["https://hoppscotch.io"],
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"]
}));

app.use(express.json({ limit: "10kb" }));

const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false
});

const BANNER_URL =
    "https://i.pinimg.com/1200x/e3/c4/42/e3c442e2990606859b9a52615a665293.jpg";

app.get("/", (req, res) => {
    res.json({
        name: "Drip Security",
        status: "online",
        version: "2.0.0"
    });
});

function clean(value, maxLength = 100) {
    return String(value)
        .replace(/[\r\n]/g, " ")
        .replace(/@/g, "@\u200b")
        .slice(0, maxLength);
}

// Monta o deep link do Roblox com JobId
function buildRobloxServerLink(placeId, jobId) {
    if (!placeId || !jobId) return null;
    return `roblox://placeId=${placeId}&gameInstanceId=${encodeURIComponent(jobId)}`;
}

app.post("/report", limiter, async (req, res) => {
    try {
        const webhook = process.env.WEBHOOK_URL;

        if (!webhook) {
            return res.status(500).json({
                error: "Webhook não configurado"
            });
        }

        const webhookURL = new URL(webhook);

        if (
            webhookURL.protocol !== "https:" ||
            webhookURL.hostname !== "discord.com" ||
            !webhookURL.pathname.startsWith("/api/webhooks/")
        ) {
            return res.status(500).json({
                error: "Webhook inválido"
            });
        }

        const {
            username,
            userId,
            placeId,
            gameName,
            accountAge,
            jobId // <-- novo campo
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
                    error: "Dados inválidos: " + name
                });
            }
        }

        if (!/^\d+$/.test(userId) || !/^\d+$/.test(placeId)) {
            return res.status(400).json({
                error: "ID inválido"
            });
        }

        const safeUsername = clean(username, 50);
        const safeGameName = clean(gameName, 100);

        const safeAccountAge =
            Number.isInteger(accountAge) &&
            accountAge >= 0 &&
            accountAge <= 100000
                ? accountAge + " days"
                : "Not provided";

        // JobId é opcional (servidor privado pode vir vazio)
        const safeJobId =
            typeof jobId === "string" && jobId.length > 0 && jobId.length <= 64
                ? jobId.replace(/[^a-zA-Z0-9\-]/g, "")
                : null;

        const serverLink = buildRobloxServerLink(placeId, safeJobId);

        let avatarURL = null;

        try {
            const avatarResponse = await fetch(
                "https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=" +
                encodeURIComponent(userId) +
                "&size=420x420&format=Png&isCircular=true"
            );

            if (avatarResponse.ok) {
                const avatarData = await avatarResponse.json();

                if (
                    avatarData.data &&
                    avatarData.data[0] &&
                    avatarData.data[0].state === "Completed"
                ) {
                    avatarURL = avatarData.data[0].imageUrl;
                }
            }
        } catch (error) {
            console.warn("[DRIP] Avatar indisponível:", error.message);
        }

        const gameLink =
            "https://www.roblox.com/games/" + placeId;

        const Embed = {
            color: 0xB51220,

            author: {
                name: "DRIP CLIENT  •  PLAYER SESSION",
                ...(avatarURL ? { icon_url: avatarURL } : {})
            },

            title: "Execution Report",

            description:
                "A new player session has been registered.\n" +
                "━━━━━━━━━━━━━━━━━━━━",

            fields: [
                {
                    name: "PLAYER",
                    value: "```" + safeUsername + "```",
                    inline: true
                },
                {
                    name: "ACCOUNT AGE",
                    value: "```" + safeAccountAge + "```",
                    inline: true
                },
                {
                    name: "PLAYER ID",
                    value: "```" + userId + "```",
                    inline: false
                },
                {
                    name: "EXPERIENCE",
                    value: "```" + safeGameName + "```",
                    inline: false
                },
                {
                    name: "PLACE ID",
                    value: "```" + placeId + "```",
                    inline: true
                },
                {
                    name: "GAME LINK",
                    value: "[Join Experience](" + gameLink + ")",
                    inline: true
                },
                // ---- NOVOS CAMPOS ----
                ...(safeJobId
                    ? [
                        {
                            name: "SERVER ID (JobId)",
                            value: "```" + safeJobId + "```",
                            inline: false
                        },
                        {
                            name: "SERVER LINK",
                            value: "```" + serverLink + "```",
                            inline: false
                        }
                    ]
                    : [
                        {
                            name: "SERVER ID (JobId)",
                            value: "```Privado / não disponível```",
                            inline: false
                        }
                    ])
                // ---- FIM ----
            ],

            ...(avatarURL
                ? {
                    thumbnail: {
                        url: avatarURL
                    }
                }
                : {}),

            image: {
                url: BANNER_URL
            },

            footer: {
                text: "DRIP CLIENT  •  EXECUTION LOGGER"
            },

            timestamp: new Date().toISOString()
        };

        const Payload = {
            username: "Drip Client",
            allowed_mentions: {
                parse: []
            },
            embeds: [Embed]
        };

        const discordResponse = await fetch(webhook, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(Payload),
            signal: AbortSignal.timeout(10000)
        });

        if (!discordResponse.ok) {
            console.error(
                "[DRIP] Discord status:",
                discordResponse.status
            );

            return res.status(502).json({
                error: "Falha ao enviar relatório"
            });
        }

        console.log("[DRIP] Relatório enviado:", safeUsername);

        return res.json({
            success: true,
            message: "Relatório enviado"
        });

    } catch (error) {
        console.error("[DRIP] Report error:", error);

        return res.status(500).json({
            error: "Erro interno"
        });
    }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(
        "[DRIP SECURITY] Online na porta " + PORT
    );
});
