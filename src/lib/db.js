// Almacenamiento persistente sencillo en JSON (data/db.json).
// Escritura atómica y con "debounce" para no machacar el disco.
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const HOUR = 60 * 60 * 1000;

const DEFAULT_GUILD = {
	logChannelId: null,
	modLogChannelId: null,
	welcome: {
		enabled: false,
		channelId: null,
		message: '¡Bienvenido/a {usuario} a **{servidor}**! Ya somos {miembros} miembros.',
		leaveEnabled: false,
		leaveMessage: '**{nombre}** ha abandonado el servidor.',
		autoRoleIds: [],
	},
	verification: {
		enabled: false,
		channelId: null,
		unverifiedRoleId: null,
		verifiedRoleId: null,
		minAccountAgeDays: 0,
		kickUnverifiedHours: 0,
	},
	automod: {
		enabled: true,
		antiSpam: true,
		spamMaxMessages: 6,
		spamIntervalSec: 5,
		antiDuplicates: true,
		antiInvites: true,
		antiLinks: false,
		allowedDomains: ['youtube.com', 'youtu.be', 'tenor.com', 'giphy.com', 'twitch.tv', 'spotify.com'],
		maxMentions: 5,
		antiCaps: true,
		capsPercent: 70,
		badWords: [],
		exemptRoleIds: [],
		exemptChannelIds: [],
	},
	antiraid: {
		enabled: true,
		joinThreshold: 8,
		intervalSec: 10,
		action: 'kick',
		durationMinutes: 15,
		activeUntil: 0,
		previousVerificationLevel: null,
	},
	warns: {
		expireDays: 30,
		thresholds: [
			{ count: 3, action: 'timeout', durationMs: HOUR },
			{ count: 5, action: 'timeout', durationMs: 24 * HOUR },
			{ count: 7, action: 'kick' },
			{ count: 9, action: 'ban' },
		],
	},
	tickets: {
		categoryId: null,
		supportRoleId: null,
		counter: 0,
	},
	music: {
		djRoleId: null,
		defaultVolume: 60,
	},
	lockdown: {
		active: false,
		channelIds: [],
	},
};

let state = { guilds: {}, warnings: {}, tempbans: [], tickets: {} };

function load() {
	try {
		if (fs.existsSync(DB_FILE)) {
			state = { ...state, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
		}
	}
	catch (err) {
		console.error('[db] Error al cargar la base de datos, se hará copia de seguridad:', err.message);
		try {
			fs.copyFileSync(DB_FILE, `${DB_FILE}.corrupt-${Date.now()}`);
		}
		catch {
			// Nada que hacer
		}
	}
}

function saveNow() {
	try {
		fs.mkdirSync(DATA_DIR, { recursive: true });
		const tmp = `${DB_FILE}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify(state, null, '\t'));
		fs.renameSync(tmp, DB_FILE);
	}
	catch (err) {
		console.error('[db] Error al guardar:', err);
	}
}

let saveTimer = null;
function save() {
	if (saveTimer) return;
	saveTimer = setTimeout(() => {
		saveTimer = null;
		saveNow();
	}, 1000);
}

function flush() {
	if (saveTimer) {
		clearTimeout(saveTimer);
		saveTimer = null;
	}
	saveNow();
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function fillDefaults(target, defaults) {
	for (const [key, value] of Object.entries(defaults)) {
		if (target[key] === undefined) target[key] = clone(value);
		else if (isPlainObject(value) && isPlainObject(target[key])) fillDefaults(target[key], value);
	}
	return target;
}

/** Devuelve la configuración "viva" de un servidor (mutarla y luego llamar a save()). */
function guild(guildId) {
	if (!state.guilds[guildId]) state.guilds[guildId] = {};
	return fillDefaults(state.guilds[guildId], DEFAULT_GUILD);
}

function allGuildIds() {
	return Object.keys(state.guilds);
}

// ---------- Advertencias ----------
function userWarnings(guildId, userId) {
	state.warnings[guildId] ??= {};
	state.warnings[guildId][userId] ??= [];
	return state.warnings[guildId][userId];
}

function addWarning(guildId, userId, { reason, moderatorId, auto = false }) {
	const list = userWarnings(guildId, userId);
	const id = Math.random().toString(36).slice(2, 8);
	list.push({ id, reason, moderatorId, auto, at: Date.now() });
	save();
	return id;
}

function activeWarnings(guildId, userId) {
	const { expireDays } = guild(guildId).warns;
	const list = userWarnings(guildId, userId);
	if (!expireDays) return list;
	const limit = Date.now() - expireDays * 24 * HOUR;
	return list.filter((w) => w.at >= limit);
}

function removeWarning(guildId, userId, warnId) {
	const list = userWarnings(guildId, userId);
	const idx = list.findIndex((w) => w.id === warnId);
	if (idx === -1) return false;
	list.splice(idx, 1);
	save();
	return true;
}

function clearWarnings(guildId, userId) {
	const count = userWarnings(guildId, userId).length;
	state.warnings[guildId][userId] = [];
	save();
	return count;
}

// ---------- Baneos temporales ----------
function addTempban(guildId, userId, until) {
	state.tempbans = state.tempbans.filter((t) => !(t.guildId === guildId && t.userId === userId));
	state.tempbans.push({ guildId, userId, until });
	save();
}

function removeTempban(guildId, userId) {
	state.tempbans = state.tempbans.filter((t) => !(t.guildId === guildId && t.userId === userId));
	save();
}

function expiredTempbans() {
	const now = Date.now();
	return state.tempbans.filter((t) => t.until <= now);
}

// ---------- Tickets ----------
function tickets(guildId) {
	state.tickets[guildId] ??= {};
	return state.tickets[guildId];
}

load();

module.exports = {
	guild,
	allGuildIds,
	save,
	flush,
	addWarning,
	activeWarnings,
	userWarnings,
	removeWarning,
	clearWarnings,
	addTempban,
	removeTempban,
	expiredTempbans,
	tickets,
	DEFAULT_GUILD,
};
