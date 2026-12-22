// ============================================
// CHANGER LE MOT DE PASSE D'UN UTILISATEUR
// Usage (dans le dossier du backend) : node scripts/changer-mot-de-passe.js
//
// Le script te demande :
//   1. l'identifiant de la personne (nom d'utilisateur, e-mail ou téléphone)
//   2. le nouveau mot de passe (tapé deux fois, rien ne s'affiche à l'écran)
// Le mot de passe est haché avec bcrypt avant d'être enregistré.
// Il n'est jamais affiché ni écrit dans un fichier.
// ============================================

const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const readline = require("readline");
const bcrypt = require("bcryptjs");
const { Client } = require("pg");

// Question normale (on voit ce qu'on tape)
function demander(question) {
    return new Promise(function (resolve) {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        rl.question(question, function (reponse) {
            rl.close();
            resolve(reponse.trim());
        });
    });
}

// Question secrète : ce qu'on tape ne s'affiche pas
function demanderCache(question) {
    return new Promise(function (resolve) {
        const entree = process.stdin;
        let saisie = "";
        process.stdout.write(question);
        if (entree.isTTY) entree.setRawMode(true);
        entree.resume();
        entree.setEncoding("utf8");

        function terminer() {
            entree.removeListener("data", surTouche);
            if (entree.isTTY) entree.setRawMode(false);
            entree.pause();
            process.stdout.write("\n");
        }

        function surTouche(touches) {
            for (const touche of touches) {
                if (touche === "\u0003") {            // Ctrl + C
                    terminer();
                    process.exit(1);
                } else if (touche === "\r" || touche === "\n") {   // Entrée
                    terminer();
                    resolve(saisie);
                    return;
                } else if (touche === "\u007f" || touche === "\b") { // Effacer
                    saisie = saisie.slice(0, -1);
                } else {
                    saisie += touche;
                }
            }
        }

        entree.on("data", surTouche);
    });
}

function motDePasseValide(mdp) {
    if (mdp.length < 8) return "Le mot de passe doit faire au moins 8 caractères.";
    if (!/[A-Z]/.test(mdp) || !/\d/.test(mdp)) return "Il doit contenir au moins une majuscule et un chiffre.";
    return null;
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

    try {
        const identifiant = await demander("Identifiant de la personne (nom d'utilisateur, e-mail ou téléphone) : ");
        if (!identifiant) {
            console.log("❌ Rien tapé. Annulé.");
            return;
        }

        const trouve = await client.query(
            "SELECT id, username, prenom, nom, email FROM utilisateurs WHERE username = $1 OR email = $1 OR telephone = $1",
            [identifiant]
        );

        if (trouve.rowCount === 0) {
            console.log("❌ Aucun compte trouvé avec cet identifiant.");
            return;
        }
        if (trouve.rowCount > 1) {
            console.log("❌ Plusieurs comptes correspondent. Utilise le nom d'utilisateur exact.");
            return;
        }

        const u = trouve.rows[0];
        console.log("\nCompte trouvé :");
        console.log("  Nom d'utilisateur : " + u.username);
        console.log("  Nom               : " + [u.prenom, u.nom].filter(Boolean).join(" "));
        console.log("  E-mail            : " + u.email + "\n");

        const confirmation = await demander("Changer le mot de passe de ce compte ? (oui/non) : ");
        if (confirmation.toLowerCase() !== "oui") {
            console.log("Annulé. Rien n'a été modifié.");
            return;
        }

        const mdp1 = await demanderCache("Nouveau mot de passe (rien ne s'affiche, c'est normal) : ");
        const probleme = motDePasseValide(mdp1);
        if (probleme) {
            console.log("❌ " + probleme + " Rien n'a été modifié.");
            return;
        }
        const mdp2 = await demanderCache("Tape-le une deuxième fois : ");
        if (mdp1 !== mdp2) {
            console.log("❌ Les deux mots de passe sont différents. Rien n'a été modifié.");
            return;
        }

        const hash = await bcrypt.hash(mdp1, 10);
        await client.query("UPDATE utilisateurs SET password = $1 WHERE id = $2", [hash, u.id]);

        console.log("✅ Mot de passe changé pour « " + u.username + " ». La personne peut se connecter avec le nouveau.");
    } finally {
        await client.end();
    }
}

main().catch(function (erreur) {
    console.log("❌ Erreur : " + erreur.message);
    process.exit(1);
});
