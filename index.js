const { ethers } = require("ethers");
const { Client } = require("pg");
const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors());

// --- الإعدادات الخاصة بك ---
const DB_URL = "Postgresql://boro_user:HB8VbGTGeBfqn4llBoGVEEuZqhERQxci@dpg-d7hd1hvaqgkc739932g0-a/boro";
const INFURA_ID = "cb21c475771d4858b8dbe1ff83049f5d";
const USDT_ADDR = "0xdAC17F958D2ee523a2206206994597C13D831ec7";

const client = new Client({
    connectionString: DB_URL,
    ssl: { rejectUnauthorized: false }
});

async function runTracker() {
    try {
        await client.connect();
        console.log("Connected to Boro Database Successfully");

        // إنشاء الجدول إذا لم يكن موجوداً
        await client.query(`
            CREATE TABLE IF NOT EXISTS usdt_p2p_history (
                id SERIAL PRIMARY KEY,
                sender TEXT,
                receiver TEXT,
                amount NUMERIC,
                hash TEXT UNIQUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        const provider = new ethers.JsonRpcProvider(`https://mainnet.infura.io/v3/${INFURA_ID}`);
        const contract = new ethers.Contract(USDT_ADDR, [
            "event Transfer(address indexed from, address indexed to, uint256 value)"
        ], provider);

        contract.on("Transfer", async (from, to, value, event) => {
            const amount = Number(ethers.formatUnits(value, 6));

            // الفلترة: المبلغ بين 0.5 و 15 دولار
            if (amount >= 0.5 && amount <= 15) {
                // التأكد أنها تحويلات مباشرة (P2P) وليست Swaps (تجنب العقود الذكية)
                const [codeFrom, codeTo] = await Promise.all([
                    provider.getCode(from),
                    provider.getCode(to)
                ]);

                if (codeFrom === "0x" && codeTo === "0x") {
                    try {
                        await client.query(
                            "INSERT INTO usdt_p2p_history (sender, receiver, amount, hash) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
                            [from, to, amount, event.log.transactionHash]
                        );
                        console.log(`Saved: ${amount} USDT`);
                    } catch (e) {
                        console.error("Database Save Error");
                    }
                }
            }
        });
    } catch (err) {
        console.error("Initialization Error:", err);
    }
}

// واجهة العرض Dashboard
app.get("/", async (req, res) => {
    try {
        const result = await client.query("SELECT * FROM usdt_p2p_history ORDER BY id DESC LIMIT 50");
        let rows = result.rows.map(r => `
            <tr>
                <td style="font-family:monospace; color:#888;">${r.sender.slice(0,20)}...</td>
                <td style="font-family:monospace; color:#888;">${r.receiver.slice(0,20)}...</td>
                <td style="color:#10b981; font-weight:bold; font-size:1.1em;">${Number(r.amount).toFixed(2)} USDT</td>
                <td><a href="https://etherscan.io/tx/${r.hash}" target="_blank" style="color:#3498db; text-decoration:none; border:1px solid #3498db; padding:2px 5px; border-radius:4px;">View TX</a></td>
                <td style="font-size:12px; color:#555;">${new Date(r.created_at).toLocaleString()}</td>
            </tr>
        `).join('');

        res.send(`
            <!DOCTYPE html>
            <html dir="rtl">
            <head>
                <meta charset="UTF-8">
                <title>USDT P2P Monitor</title>
                <style>
                    body { background:#0a0a0a; color:#eee; font-family:sans-serif; padding:20px; text-align:center; }
                    .container { max-width: 1000px; margin: auto; background:#111; padding:20px; border-radius:10px; border:1px solid #222; }
                    table { width:100%; border-collapse:collapse; margin-top:20px; }
                    th, td { border-bottom:1px solid #222; padding:12px; text-align:right; }
                    th { color:#aaa; font-size:0.9em; }
                    .status { color:#10b981; margin-bottom:15px; display:block; }
                </style>
            </head>
            <body>
                <div class="container">
                    <h2>رادار تحويلات USDT المباشرة (0.5$ - 15$)</h2>
                    <span class="status">● النظام يعمل ويراقب البلوكشين حالياً</span>
                    <table>
                        <thead>
                            <tr><th>المرسل</th><th>المستقبل</th><th>المبلغ</th><th>المعاملة</th><th>التاريخ</th></tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                </div>
                <script>setTimeout(() => location.reload(), 20000);</script>
            </body>
            </html>
        `);
    } catch (e) {
        res.status(500).send("جاري الاتصال بقاعدة البيانات...");
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server started on port ${PORT}`);
    runTracker();
});
