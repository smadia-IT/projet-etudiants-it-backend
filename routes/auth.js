// ============================================
// ROUTES D'AUTHENTIFICATION (PostgreSQL)
// ============================================

const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { pool } = require("../db/database");

const JWT_SECRET = process.env.JWT_SECRET;
// Pas de valeur de secours écrite dans le code : sans secret, le serveur refuse de démarrer
if (!JWT_SECRET) {
    console.error("❌ JWT_SECRET est absent : ajoute-le dans Render → Environment.");
    process.exit(1);
}
if (JWT_SECRET.length < 32) {
    console.warn("⚠️ JWT_SECRET fait moins de 32 caractères : génères-en un plus long.");
}
const JWT_EXPIRATION = "7d";

// ============================================
// VALIDATION DU NUMÉRO DE TÉLÉPHONE
// ============================================
function validerTelephone(tel) {
    // Format accepté : +XXX-XXXXXXXXX (indicatif - numéro)
    // Exemple : +243-823456789
    const regex = /^\+\d{1,4}-\d{6,15}$/;
    return regex.test(tel);
}

// Accepte "+243 823456789" ou "+243-823456789" et renvoie toujours "+243-823456789"
function normaliserTelephone(tel) {
    const propre = (tel || "").trim();
    const m = propre.match(/^\+(\d{1,4})[\s-]+(\d{6,15})$/);
    return m ? `+${m[1]}-${m[2]}` : null;
}
// ============================================
// POST /api/auth/register — Inscription
// ============================================
router.post("/register", async (req, res) => {
    try {
        const { username, email, password, prenom, nom, telephone } = req.body;

        // Validation des champs obligatoires
        if (!username || !email || !password || !prenom || !nom || !telephone) {
            return res.status(400).json({
                success: false,
                error: "Tous les champs sont obligatoires : username, email, password, prenom, nom, telephone"
            });
        }

        if (username.length < 3) {
            return res.status(400).json({
                success: false,
                error: "Le nom d'utilisateur doit faire au moins 3 caractères"
            });
        }

        if (prenom.trim().length < 2) {
            return res.status(400).json({
                success: false,
                error: "Le prénom doit faire au moins 2 caractères"
            });
        }

        if (nom.trim().length < 2) {
            return res.status(400).json({
                success: false,
                error: "Le nom doit faire au moins 2 caractères"
            });
        }

                const telephoneNormalise = normaliserTelephone(telephone);
        if (!telephoneNormalise) {
            return res.status(400).json({
                success: false,
                error: "Numéro de téléphone invalide. Exemple : +243 823456789"
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                success: false,
                error: "Le mot de passe doit faire au moins 8 caractères"
            });
        }

        if (!/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
            return res.status(400).json({
                success: false,
                error: "Le mot de passe doit contenir au moins une majuscule et un chiffre"
            });
        }

        // Vérifier si l'utilisateur existe déjà
        const existantResult = await pool.query(
            "SELECT * FROM utilisateurs WHERE username = $1 OR email = $2 OR telephone = $3",
            [username, email, telephone]
        );

        if (existantResult.rowCount > 0) {
            const existant = existantResult.rows[0];
            let message = "Ce compte existe déjà";
            if (existant.username === username) message = "Ce nom d'utilisateur est déjà utilisé";
            else if (existant.email === email) message = "Cet email est déjà utilisé";
            else if (existant.telephone === telephone) message = "Ce numéro de téléphone est déjà utilisé";
            
            return res.status(409).json({
                success: false,
                error: message
            });
        }

        // Hacher le mot de passe
        const hash = await bcrypt.hash(password, 10);

        // Insérer dans la base
        const insertResult = await pool.query(`
            INSERT INTO utilisateurs (username, email, password, prenom, nom, telephone)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id
        `, [username, email, hash, prenom.trim(), nom.trim(), telephone]);

        const userId = insertResult.rows[0].id;

        // Créer le JWT
        const token = jwt.sign(
            { id: userId, username },
            JWT_SECRET,
            { expiresIn: JWT_EXPIRATION }
        );

        res.status(201).json({
            success: true,
            message: "Inscription réussie",
            token,
            user: {
                id: userId,
                username,
                email,
                prenom: prenom.trim(),
                nom: nom.trim(),
                telephone
            }
        });
    } catch (erreur) {
        res.status(500).json({ success: false, error: erreur.message });
    }
});

// ============================================
// POST /api/auth/login — Connexion
// ============================================
router.post("/login", async (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password) {
            return res.status(400).json({
                success: false,
                error: "Champs obligatoires : username, password"
            });
        }

        // Chercher l'utilisateur (par username, email OU téléphone)
        const userResult = await pool.query(`
            SELECT * FROM utilisateurs 
            WHERE username = $1 OR email = $1 OR telephone = $1
        `, [username]);

        const user = userResult.rows[0];

        if (!user) {
            return res.status(401).json({
                success: false,
                error: "Identifiant ou mot de passe incorrect"
            });
        }

        const valide = await bcrypt.compare(password, user.password);
        if (!valide) {
            return res.status(401).json({
                success: false,
                error: "Identifiant ou mot de passe incorrect"
            });
        }

        const token = jwt.sign(
            { id: user.id, username: user.username },
            JWT_SECRET,
            { expiresIn: JWT_EXPIRATION }
        );

        // ✅ Vérifier si le profil est complet
        const profilComplet = user.prenom && user.nom && user.telephone;

        res.json({
            success: true,
            message: "Connexion réussie",
            token,
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                prenom: user.prenom,
                nom: user.nom,
                telephone: user.telephone,
                avatar_url: user.avatar_url
            },
            profil_complet: !!profilComplet
        });
    } catch (erreur) {
        res.status(500).json({ success: false, error: erreur.message });
    }
});

// ============================================
// POST /api/auth/completer-profil — Compléter un profil incomplet
// ============================================
router.post("/completer-profil", authMiddleware, async (req, res) => {
    try {
        const { prenom, nom, telephone } = req.body;

        if (!prenom || !nom || !telephone) {
            return res.status(400).json({
                success: false,
                error: "Champs obligatoires : prenom, nom, telephone"
            });
        }

        if (prenom.trim().length < 2 || nom.trim().length < 2) {
            return res.status(400).json({
                success: false,
                error: "Prénom et nom doivent faire au moins 2 caractères"
            });
        }

        if (!validerTelephone(telephone)) {
            return res.status(400).json({
                success: false,
                error: "Numéro de téléphone invalide. Format attendu : +243-823456789"
            });
        }

        // Vérifier que le téléphone n'est pas déjà utilisé par un autre
        const existantResult = await pool.query(
            "SELECT id FROM utilisateurs WHERE telephone = $1 AND id != $2",
            [telephone, req.user.id]
        );

        if (existantResult.rowCount > 0) {
            return res.status(409).json({
                success: false,
                error: "Ce numéro de téléphone est déjà utilisé"
            });
        }

        // Mettre à jour
        const updateResult = await pool.query(`
            UPDATE utilisateurs 
            SET prenom = $1, nom = $2, telephone = $3
            WHERE id = $4
            RETURNING id, username, email, prenom, nom, telephone
        `, [prenom.trim(), nom.trim(), telephone, req.user.id]);

        res.json({
            success: true,
            message: "Profil complété",
            user: updateResult.rows[0]
        });
    } catch (erreur) {
        res.status(500).json({ success: false, error: erreur.message });
    }
});

// ============================================
// GET /api/auth/me — Informations de l'utilisateur connecté
// ============================================
router.get("/me", authMiddleware, async (req, res) => {
    try {
        const userResult = await pool.query(
            "SELECT id, username, email, prenom, nom, telephone, avatar_url, created_at FROM utilisateurs WHERE id = $1",
            [req.user.id]
        );

        const user = userResult.rows[0];

        if (!user) {
            return res.status(404).json({ 
                success: false, 
                error: "Utilisateur introuvable" 
            });
        }

        const profilComplet = user.prenom && user.nom && user.telephone;

        res.json({ 
            success: true, 
            data: user,
            profil_complet: !!profilComplet
        });
    } catch (erreur) {
        res.status(500).json({ success: false, error: erreur.message });
    }
});

// ============================================
// MIDDLEWARE D'AUTHENTIFICATION
// ============================================
function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({
            success: false,
            error: "Token manquant ou invalide"
        });
    }

    const token = authHeader.substring(7);

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;

        const { pool } = require("../db/database");
        pool.query(
            "UPDATE utilisateurs SET derniere_activite = CURRENT_TIMESTAMP WHERE id = $1",
            [decoded.id]
        ).catch(err => console.error("Erreur update activité:", err.message));
        
        next();
    } catch (erreur) {
        return res.status(401).json({
            success: false,
            error: "Token invalide ou expiré"
        });
    }
}
// ============================================
// DELETE /api/auth/compte — Supprimer mon compte et mes données
// ============================================
router.delete("/compte", authMiddleware, async (req, res) => {
    const client = await pool.connect();
    try {
        const { password } = req.body;
        const monId = req.user.id;

        // Confirmation par mot de passe : évite une suppression accidentelle ou par un tiers
        const userResult = await client.query("SELECT password FROM utilisateurs WHERE id = $1", [monId]);
        const user = userResult.rows[0];
        if (!user) {
            return res.status(404).json({ success: false, error: "Compte introuvable" });
        }
        const valide = await bcrypt.compare(password || "", user.password);
        if (!valide) {
            return res.status(401).json({ success: false, error: "Mot de passe incorrect" });
        }

        await client.query("BEGIN");
        await client.query("DELETE FROM push_subscriptions WHERE user_id = $1", [monId]);
        await client.query("DELETE FROM reactions WHERE user_id = $1", [monId]);
        await client.query("DELETE FROM notifications WHERE user_id = $1", [monId]);
        await client.query("DELETE FROM conversations_cachees WHERE user_id = $1 OR autre_user_id = $1", [monId]);
        await client.query("DELETE FROM messages WHERE expediteur_id = $1 OR destinataire_id = $1", [monId]);
        await client.query("DELETE FROM commentaires WHERE user_id = $1", [monId]);
        await client.query("DELETE FROM posts WHERE user_id = $1", [monId]);
        await client.query("DELETE FROM amities WHERE user_id_1 = $1 OR user_id_2 = $1", [monId]);
        await client.query("DELETE FROM coffres_quotidiens WHERE user_id = $1", [monId]);
        await client.query("DELETE FROM utilisateurs WHERE id = $1", [monId]);
        await client.query("COMMIT");

        res.json({ success: true, message: "Compte supprimé" });
    } catch (erreur) {
        await client.query("ROLLBACK").catch(() => {});
        res.status(500).json({ success: false, error: erreur.message });
    } finally {
        client.release();
    }
});
// ============================================
// POST /api/auth/signaler — Signaler un contenu
// ============================================
const TYPES_SIGNALABLES = ["message", "sujet", "commentaire", "profil"];
const MAX_SIGNALEMENTS_PAR_HEURE = 20;

// Retrouve l'auteur du contenu signalé et une copie de son texte.
// Le serveur ne fait pas confiance au navigateur : il relit tout dans la base.
async function trouverContenuSignale(type, id, monId) {
    let resultat;

    if (type === "message") {
        // On ne peut signaler qu'un message de ses propres conversations
        resultat = await pool.query(`
            SELECT expediteur_id AS auteur_id,
                   LEFT(CASE WHEN audio_url IS NOT NULL THEN '[Message vocal] ' || audio_url
                             ELSE COALESCE(contenu, '') END, 300) AS apercu
            FROM messages
            WHERE id = $1 AND (expediteur_id = $2 OR destinataire_id = $2)
        `, [id, monId]);
    } else if (type === "sujet") {
        resultat = await pool.query(`
            SELECT user_id AS auteur_id, LEFT(titre || ' — ' || contenu, 300) AS apercu
            FROM posts WHERE id = $1
        `, [id]);
    } else if (type === "commentaire") {
        resultat = await pool.query(`
            SELECT user_id AS auteur_id, LEFT(contenu, 300) AS apercu
            FROM commentaires WHERE id = $1
        `, [id]);
    } else {
        resultat = await pool.query(`
            SELECT id AS auteur_id, username AS apercu
            FROM utilisateurs WHERE id = $1
        `, [id]);
    }

    return resultat.rows[0] || null;
}

router.post("/signaler", authMiddleware, async (req, res) => {
    try {
        const { type, cible_id, motif } = req.body;
        const id = parseInt(cible_id, 10);

        if (!TYPES_SIGNALABLES.includes(type) || !Number.isInteger(id) || id <= 0) {
            return res.status(400).json({ success: false, error: "Signalement invalide" });
        }

        const monId = Number(req.user.id);
        const contenu = await trouverContenuSignale(type, id, monId);

        if (!contenu) {
            return res.status(404).json({ success: false, error: "Contenu introuvable" });
        }
        if (Number(contenu.auteur_id) === monId) {
            return res.status(400).json({ success: false, error: "Tu ne peux pas signaler ton propre contenu" });
        }

        // Déjà signalé par cette personne : pas de doublon
        const dejaFait = await pool.query(
            "SELECT 1 FROM signalements WHERE signale_par = $1 AND type = $2 AND cible_id = $3",
            [monId, type, id]
        );
        if (dejaFait.rowCount > 0) {
            return res.json({ success: true, deja: true, message: "Tu as déjà signalé ce contenu. Merci !" });
        }

        // Limite anti-abus
        const recents = await pool.query(
            "SELECT COUNT(*) AS nb FROM signalements WHERE signale_par = $1 AND date > NOW() - INTERVAL '1 hour'",
            [monId]
        );
        if (parseInt(recents.rows[0].nb, 10) >= MAX_SIGNALEMENTS_PAR_HEURE) {
            return res.status(429).json({ success: false, error: "Trop de signalements en peu de temps. Réessaie plus tard." });
        }

        const motifPropre = typeof motif === "string" ? motif.trim().slice(0, 255) : "";

        await pool.query(`
            INSERT INTO signalements (signale_par, type, cible_id, motif, auteur_id, apercu)
            VALUES ($1, $2, $3, $4, $5, $6)
        `, [monId, type, id, motifPropre, contenu.auteur_id, contenu.apercu]);

        res.status(201).json({ success: true, message: "Merci, le contenu a été signalé." });
    } catch (erreur) {
        console.error("Erreur signalement:", erreur.message);
        res.status(500).json({ success: false, error: "Erreur serveur" });
    }
});

module.exports = {
    router,
    authMiddleware
};