// ============================================
// SAUVEGARDE COMPLÈTE DE LA BASE
// Usage (dans le dossier du backend) : node scripts/sauvegarde.js
// Crée un fichier dans le dossier "backups" (ignoré par Git).
// ATTENTION : ce fichier contient des données personnelles
// (comptes, messages). Ne le mets jamais sur GitHub.
// ============================================

const path = require("path");
const fs = require("fs");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const { Client } = require("pg");

function deuxChiffres(n) {
    return String(n).padStart(2, "0");
}

async function main() {
    if (!process.env.DATABASE_URL) {
        console.log("❌ DATABASE_URL est absent du fichier .env (dans le dossier du backend).");
        process.exit(1);
    }

    const client = new Client({
        connectionString: process.env.DATABASE_URL,
        ssl: { rejectUnauthorized: false },
        connectionTimeoutMillis: 45000,
        keepAlive: true
    });

    try {
        await client.connect();
    } catch (erreur) {
        console.log("❌ Connexion impossible : " + erreur.message);
        process.exit(1);
    }

    const sauvegarde = { date: new Date().toISOString(), tables: {} };

    try {
        // Toutes les tables du schéma public (une nouvelle table est donc sauvegardée automatiquement)
        const liste = await client.query(`
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
            ORDER BY table_name
        `);

        console.log("\n💾 Sauvegarde en cours...\n");
        for (const ligne of liste.rows) {
            const nom = ligne.table_name;
            const resultat = await client.query(`SELECT * FROM "${nom.replace(/"/g, '""')}"`);
            sauvegarde.tables[nom] = resultat.rows;
            console.log(nom.padEnd(25) + " : " + resultat.rows.length + " ligne(s)");
        }
    } catch (erreur) {
        console.log("❌ Erreur pendant la sauvegarde : " + erreur.message);
        process.exit(1);
    } finally {
        await client.end().catch(() => {});
    }

    const dossier = path.join(__dirname, "..", "backups");
    if (!fs.existsSync(dossier)) fs.mkdirSync(dossier);

    const d = new Date();
    const nomFichier = "sauvegarde_" + d.getFullYear() + "-" + deuxChiffres(d.getMonth() + 1) + "-" + deuxChiffres(d.getDate())
        + "_" + deuxChiffres(d.getHours()) + "h" + deuxChiffres(d.getMinutes()) + ".json";
    const fichier = path.join(dossier, nomFichier);
    fs.writeFileSync(fichier, JSON.stringify(sauvegarde, null, 2));

    const ko = Math.round(fs.statSync(fichier).size / 1024);
    console.log("\n✅ Sauvegarde terminée : " + fichier + " (" + ko + " Ko)");
    console.log("⚠️  Fichier privé : ne le mets pas sur GitHub et ne l'envoie à personne.\n");
}

main();
