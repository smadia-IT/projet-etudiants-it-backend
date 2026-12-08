// ============================================
// BASE DE DONNÉES POSTGRESQL
// ============================================

const { Pool } = require("pg");
const fs = require("fs");
const path = require("path");

// Configuration de la connexion
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
});

// ============================================
// INITIALISATION DES TABLES
// ============================================

async function initialiserTables() {
    try {
        // Table des mots
        await pool.query(`
            CREATE TABLE IF NOT EXISTS mots (
                id SERIAL PRIMARY KEY,
                mot TEXT NOT NULL UNIQUE,
                definition TEXT NOT NULL,
                domaine TEXT NOT NULL,
                niveau TEXT DEFAULT 'Débutant',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

                      // Table des utilisateurs
        await pool.query(`
            CREATE TABLE IF NOT EXISTS utilisateurs (
                id SERIAL PRIMARY KEY,
                username TEXT NOT NULL UNIQUE,
                email TEXT NOT NULL UNIQUE,
                password TEXT NOT NULL,
                prenom TEXT,
                nom TEXT,
                telephone TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                derniere_activite TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                dernier_rappel_envoye TIMESTAMP
            )
        `);

        // ✅ MIGRATION : ajouter les colonnes si elles n'existent pas (utilisateurs existants)
        await pool.query(`
            ALTER TABLE utilisateurs 
            ADD COLUMN IF NOT EXISTS prenom TEXT
        `);
        
        await pool.query(`
            ALTER TABLE utilisateurs 
            ADD COLUMN IF NOT EXISTS nom TEXT
        `);
        
        await pool.query(`
            ALTER TABLE utilisateurs 
            ADD COLUMN IF NOT EXISTS telephone TEXT
        `);
        
        await pool.query(`
            ALTER TABLE utilisateurs 
            ADD COLUMN IF NOT EXISTS derniere_activite TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        `);
        
        await pool.query(`
            ALTER TABLE utilisateurs 
            ADD COLUMN IF NOT EXISTS dernier_rappel_envoye TIMESTAMP
        `);
                // ✅ Colonne avatar_url pour la photo de profil
        await pool.query(`
            ALTER TABLE utilisateurs 
            ADD COLUMN IF NOT EXISTS avatar_url TEXT
        `);

        // Table des amitiés
        await pool.query(`
            CREATE TABLE IF NOT EXISTS amities (
                id SERIAL PRIMARY KEY,
                user_id_1 INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                user_id_2 INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                statut TEXT NOT NULL DEFAULT 'en_attente',
                date_demande TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                date_reponse TIMESTAMP,
                UNIQUE(user_id_1, user_id_2)
            )
        `);

        // Table des messages
        await pool.query(`
            CREATE TABLE IF NOT EXISTS messages (
                id SERIAL PRIMARY KEY,
                expediteur_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                destinataire_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                contenu TEXT,
                lu INTEGER DEFAULT 0,
                audio_url TEXT,
                date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

                // ✅ MIGRATION : colonne audio_url si elle n'existe pas
        await pool.query(`
            ALTER TABLE messages 
            ADD COLUMN IF NOT EXISTS audio_url TEXT
        `);
        // Index pour accélérer les recherches de messages entre 2 utilisateurs
        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_messages_conversation 
            ON messages (expediteur_id, destinataire_id, date DESC)
        `);

        // Index pour accélérer le comptage des messages non lus
        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_messages_non_lus 
            ON messages (destinataire_id, lu)
        `);

        // Table des posts (forum)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS posts (
                id SERIAL PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                titre TEXT NOT NULL,
                contenu TEXT NOT NULL,
                domaine TEXT NOT NULL,
                date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        // Table des commentaires
        await pool.query(`
            CREATE TABLE IF NOT EXISTS commentaires (
                id SERIAL PRIMARY KEY,
                post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                contenu TEXT NOT NULL,
                date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        // Table des conversations cachées (suppression côté utilisateur)
await pool.query(`
    CREATE TABLE IF NOT EXISTS conversations_cachees (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
        autre_user_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
        date_masquage TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, autre_user_id)
    )
`);
await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_conversations_cachees 
    ON conversations_cachees (user_id, autre_user_id)
`);

        // Table des notifications
        await pool.query(`
            CREATE TABLE IF NOT EXISTS notifications (
                id SERIAL PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                type TEXT NOT NULL,
                titre TEXT NOT NULL,
                message TEXT,
                lien TEXT,
                lu INTEGER DEFAULT 0,
                date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        // Index pour accélérer la récupération des notifs d'un user
        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_notifications_user 
            ON notifications (user_id, date DESC)
        `);

        // Index pour compter rapidement les non-lues
        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_notifications_non_lues 
            ON notifications (user_id, lu)
        `);

                // ✅ Colonne avatar_url pour la photo de profil
        await pool.query(`
            ALTER TABLE utilisateurs 
            ADD COLUMN IF NOT EXISTS avatar_url TEXT
        `);

                // ✅ Table des abonnements aux notifications push
        await pool.query(`
            CREATE TABLE IF NOT EXISTS push_subscriptions (
                id SERIAL PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                endpoint TEXT NOT NULL UNIQUE,
                p256dh TEXT NOT NULL,
                auth TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        // Index pour accélérer la récupération des abonnements d'un user
        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_push_user 
            ON push_subscriptions (user_id)
        `);
                // ✅ MIGRATION : colonnes pour les coffres quotidiens
        await pool.query(`
            ALTER TABLE utilisateurs 
            ADD COLUMN IF NOT EXISTS points INTEGER DEFAULT 0
        `);
        
        await pool.query(`
            ALTER TABLE utilisateurs 
            ADD COLUMN IF NOT EXISTS streak_coffres INTEGER DEFAULT 0
        `);
        
        await pool.query(`
            ALTER TABLE utilisateurs 
            ADD COLUMN IF NOT EXISTS dernier_coffre TIMESTAMP
        `);

        // ✅ Table des coffres ouverts (historique)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS coffres_quotidiens (
                id SERIAL PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                jour_streak INTEGER NOT NULL,
                points_gagnes INTEGER NOT NULL,
                recompense_type TEXT,
                recompense_valeur TEXT,
                date_ouverture TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_coffres_user 
            ON coffres_quotidiens (user_id, date_ouverture DESC)
        `);

        // Table des réactions aux messages
        // (créée ici, APRÈS messages et utilisateurs : sinon "relation does not exist")
        await pool.query(`
            CREATE TABLE IF NOT EXISTS reactions (
                id SERIAL PRIMARY KEY,
                message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                emoji VARCHAR(10) NOT NULL,
                date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (message_id, user_id)
            )
        `);

        // Table des signalements de contenu (messages, sujets, commentaires, profils)
        // (créée ici, APRÈS utilisateurs, pour la même raison)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS signalements (
                id SERIAL PRIMARY KEY,
                signale_par INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                type VARCHAR(20) NOT NULL,
                cible_id INTEGER NOT NULL,
                motif VARCHAR(255),
                date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                traite BOOLEAN DEFAULT FALSE
            )
        `);

        // Colonnes ajoutées après coup : auteur du contenu signalé et copie de son texte
        // (la copie reste lisible même si l'auteur supprime ensuite son message)
        await pool.query(`ALTER TABLE signalements ADD COLUMN IF NOT EXISTS auteur_id INTEGER`);
        await pool.query(`ALTER TABLE signalements ADD COLUMN IF NOT EXISTS apercu TEXT`);

        console.log("✅ Tables initialisées (PostgreSQL)");
    } catch (erreur) {
        console.error("❌ Erreur initialisation tables:", erreur.message);
    }
}

// ============================================
// MIGRATION DES DONNÉES JSON → POSTGRESQL
// ============================================

async function migrerDonnees() {
    try {
        const jsonPath = path.join(__dirname, "..", "data", "dictionnaire.json");
        if (!fs.existsSync(jsonPath)) {
            console.log("⚠️ Fichier dictionnaire.json introuvable");
            return;
        }

        const mots = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
        let nbAjoutes = 0;
        let nbIgnores = 0;

        for (const m of mots) {
            try {
                const result = await pool.query(`
                    INSERT INTO mots (mot, definition, domaine, niveau)
                    VALUES ($1, $2, $3, $4)
                    ON CONFLICT (mot) DO NOTHING
                    RETURNING id
                `, [m.mot, m.definition, m.domaine, m.niveau || "Débutant"]);
                
                if (result.rowCount > 0) {
                    nbAjoutes++;
                } else {
                    nbIgnores++;
                }
            } catch (erreur) {
                console.error(`Erreur mot "${m.mot}":`, erreur.message);
                nbIgnores++;
            }
        }

        console.log(`✅ Migration : ${nbAjoutes} mots ajoutés, ${nbIgnores} ignorés`);

        const total = await pool.query("SELECT COUNT(*) as nb FROM mots");
        console.log(`📚 Total en base : ${total.rows[0].nb} mots`);
    } catch (erreur) {
        console.error("❌ Erreur migration:", erreur.message);
    }
}

module.exports = {
    pool,
    initialiserTables,
    migrerDonnees
};