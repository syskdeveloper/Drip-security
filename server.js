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

const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false
});

const BANNER_URL =
    "https://i.pinimg.com/1200x/e3/c4/42/e3c442e2990606859b9a52615a665293.jpg";

// Mesma chave do cliente Luau (recomendado: 16+ caracteres)
const SECRET_KEY = process.env.XOR_SECRET;

app.get("/", (req, res) => {
    res.json({
        name: "Drip Security",
        status: "online",
        version: "3.0.0"
    });
});

function clean(value, maxLength = 100) {
    return String(value)
        .replace(/[\r\n]/g, " ")
        .replace(/@/g, "@\u200b")
        .slice(0, maxLength);
}

// XOR byte a byte com chave repetida (deve espelhar o Luau)
function xorBuffer(buf, key) {
    const out = Buffer.alloc(buf.length);

    for (let i = 0; i < buf.length; i++) {
        out[i] = buf[i] ^ key.charCodeAt(i % key.length);
    }

    return out;
}

// Monta o deep link do Roblox com JobId
function buildRobloxServerLink(placeId, jobId) {
    if (!placeId || !jobId) return null;
    return `roblox://placeId=${placeId}&gameInstanceId=${encodeURIComponent(jobId)}`;
}

// Resolve o nome da experiencia a partir do placeId (Roblox API)
async function resolveGameName(placeId) {
    const universeRes = await fetch(
        "https://apis.roblox.com/universes/v1/places/" +
        encodeURIComponent(placeId) +
        "/universe",
        { signal: AbortSignal.timeout(8000) }
    );

    if (!universeRes.ok) throw new Error("Falha ao resolver universeId");

    const universeData = await universeRes.json();

    if (!universeData.universeId) throw new Error("Universe nao encontrado");

    const gameRes = await fetch(
        "https://games.roblox.com/v1/games?universeIds=" +
        encodeURIComponent(universeData.universeId),
        { signal: AbortSignal.timeout(8000) }
    );

    if (!gameRes.ok) throw new Error("Falha ao resolver jogo");

    const gameData = await gameRes.json();

    const name =
        gameData.data &&
        gameData.data[0] &&
        gameData.data[0].name;

    if (typeof name !== "string" || name.length === 0) {
        throw new Error("Experiencia nao encontrada");
    }

    return name;
}

app.post(
    "/report",
    limiter,
    express.text({ limit: "10kb", type: "*/*" }),
    async (req, res) => {
        try {
            if (!SECRET_KEY || SECRET_KEY.length < 8) {
                throw new Error("XOR_SECRET nao configurado");
            }

            const webhook = process.env.WEBHOOK_URL;

            if (!webhook) {
                throw new Error("Webhook nao configurado");
            }

            const webhookURL = new URL(webhook);

            if (
                webhookURL.protocol !== "https:" ||
                webhookURL.hostname !== "discord.com" ||
                !webhookURL.pathname.startsWith("/api/webhooks/")
            ) {
                return res.status(500).json({
                    error: "Webhook invalido"
                });
            }

            // ==========================================================
            // SERVER PIPELINE:
            // Base64 decode -> XOR decrypt -> Base64 decode -> JSON parse
            // Qualquer falha = 500
            // ==========================================================
            const rawBody = req.body;

            if (
                typeof rawBody !== "string" ||
                rawBody.trim().length === 0 ||
                rawBody.length > 8192
            ) {
                throw new Error("Payload vazio ou invalido");
            }

            const cipher = Buffer.from(rawBody.trim(), "base64");

            if (cipher.length === 0) {
                throw new Error("Base64 invalido");
            }

            const innerB64 = xorBuffer(cipher, SECRET_KEY).toString("utf8");

            if (!/^[A-Za-z0-9+/=\s]+$/.test(innerB64)) {
                throw new Error("Falha no XOR (chave incorreta?)");
            }

            let jsonText;

            try {
                jsonText = Buffer.from(innerB64, "base64").toString("utf8");
            } catch (error) {
                throw new Error("Base64 interno invalido");
            }

            let data;

            try {
                data = JSON.parse(jsonText);
            } catch (error) {
                throw new Error("JSON invalido");
            }

            if (!data || typeof data !== "object" || Array.isArray(data)) {
                throw new Error("JSON invalido");
            }
            // ==========================================================

            const {
                username,
                displayName,
                userId,
                accountAge,
                placeId,
                jobId
            } = data;

            const fields = [
                ["username", username, 50],
                ["displayName", displayName, 50],
                ["userId", userId, 30],
                ["placeId", placeId, 30]
            ];

            for (const [name, value, max] of fields) {
                if (
                    typeof value !== "string" ||
                    value.length === 0 ||
                    value.length > max
                ) {
                    return res.status(400).json({
                        error: "Dados invalidos: " + name
                    });
                }
            }

            if (!/^\d+$/.test(userId) || !/^\d+$/.test(placeId)) {
                return res.status(400).json({
                    error: "ID invalido"
                });
            }

            const safeUsername = clean(username, 50);
            const safeDisplayName = clean(displayName, 50);

            const safeAccountAge =
                Number.isInteger(accountAge) &&
                accountAge >= 0 &&
                accountAge <= 100000
                    ? accountAge + " days"
                    : "Not provided";

            // JobId e opcional (servidor privado pode vir vazio)
            const safeJobId =
                typeof jobId === "string" && jobId.length > 0 && jobId.length <= 64
                    ? jobId.replace(/[^a-zA-Z0-9\-]/g, "")
                    : null;

            // Nome do jogo resolvido no servidor (só precisa de placeId)
            const gameName = await resolveGameName(placeId);
            const safeGameName = clean(gameName, 100);

            const serverLink = buildRobloxServerLink(placeId, safeJobId);

            let avatarURL = null;

            try {
                const avatarResponse = await fetch(
                    "https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=" +
                    encodeURIComponent(userId) +
                    "&size=420x420&format=Png&isCircular=true",
                    { signal: AbortSignal.timeout(8000) }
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
                console.warn("[DRIP] Avatar indisponivel:", error.message);
            }

            const gameLink =
                "https://www.roblox.com/games/" + placeId;

            const Embed = {
                color: 0xB51220,

                author: {
                    name: "DRIP CLIENT  -  PLAYER SESSION",
                    ...(avatarURL ? { icon_url: avatarURL } : {})
                },

                title: "Execution Report",

                description:
                    "A new player session has been registered.\n" +
                    "------------------------------------",

                fields: [
                    {
                        name: "PLAYER",
                        value: "```" + safeUsername + "```",
                        inline: true
                    },
                    {
                        name: "DISPLAY NAME",
                        value: "```" + safeDisplayName + "```",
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
                                value: "```Privado / nao disponivel```",
                                inline: false
                            }
                        ])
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
                    text: "DRIP CLIENT  -  EXECUTION LOGGER"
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
                    error: "Falha ao enviar relatorio"
                });
            }

            console.log("[DRIP] Relatorio enviado:", safeUsername);

            return res.json({
                success: true,
                message: "Relatorio enviado"
            });

        } catch (error) {
            // Qualquer falha no pipeline de descriptografia/decodificacao
            // ou no resolve do jogo cai aqui -> 500
            console.error("[DRIP] Report error:", error.message);

            return res.status(500).json({
                error: "Erro interno"
            });
        }
    }
);

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(
        "[DRIP SECURITY] Online na porta " + PORT
    );
});
