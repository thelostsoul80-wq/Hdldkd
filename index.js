const { ethers } = require("ethers");
const { Client } = require("pg");
const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors());

// إعدادات قاعدة البيانات الخاصة بك
const dbConfig = {
    connectionString: "Postgresql://boro_user:HB8VbGTGeBfqn4llBoGVEEuZqhERQxci@dpg-d7hd1hvaqgkc739932g0-a/boro",
    ssl: { rejectUnauthorized: false } 
};

const INFURA_ID = "cb21c475771d4858b8dbe1ff83049f5d";
const USDT_ADDR = "0xdAC17F958D2ee523a2206206994597C13D831ec7";

async function startEngine() {
    const client = new Client(dbConfig);
    await client.connect();
    
    // إنشاء الجدول
    await client.query(`
        CREATE TABLE IF NOT EXISTS usdt_logs (
            id SERIAL PRIMARY KEY,
            sender TEXT,
            receiver TEXT,
            amount NUMERIC,
            tx_hash TEXT UNIQUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    `);

    const provider = new ethers.JsonRpcProvider(`https://mainnet.infura.io/v3/${INFURA_ID}`);
    const contract = new ethers.Contract(USDT_ADDR, [
        "event Transfer(address indexed from, address indexed to, uint256 value)"
    ], provider);

    console.log("الرادار يعمل الآن...");

    contract.on("Transfer", async (from, to, value, event) => {
        const amount = Number(ethers.formatUnits(value, 6));

        if (amount >= 0.5 && amount <= 15) {
            // التحقق أنها تحويلات مباشرة (ليست عقود منصات)
            const [codeFrom, codeTo] = await Promise.all([
                provider.getCode(from),
                provider.getCode(to)
            ]);

            if (codeFrom === "0x" && codeTo === "0x") {
                try {
                    await client.query(
                        "INSERT INTO usdt_logs (sender, receiver, amount, tx_hash) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
                        [from, to, amount, event.log.transactionHash]
                    );
                    console.log(`تم حفظ عملية بقيمة: ${amount} USDT`);
                } catch (err) {
                    console.error("خطأ في الداتابيز:", err.message);
                }
            }
        }
    });

    // API لجلب البيانات للواجهة
    app.get("/api/logs", async (req, res) => {
        const result = await client.query("SELECT * FROM usdt_logs ORDER BY id DESC LIMIT 100");
        res.json(result.rows);
    });
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => startEngine());
