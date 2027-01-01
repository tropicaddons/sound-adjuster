'use strict';

(function initializeSiteProfiles(root) {
	const PROFILE_VERSION = 1;
	const PROFILE_KEY_PREFIX = 'soundAdjuster.siteProfile.v1.';
	// The background is the sole audio-state writer. All profile modules share this
	// queue so read/modify/write and bulk deletion are ordered across UI requests.
	const writeQueues = new WeakMap();
	function enqueueStorageWrite(storageArea, operation) {
		const previous = writeQueues.get(storageArea) || Promise.resolve();
		const result = previous.then(operation);
		const settled = result.catch(() => {});
		writeQueues.set(storageArea, settled);
		settled.then(() => {
			if (writeQueues.get(storageArea) === settled) writeQueues.delete(storageArea);
		});
		return result;
	}
	root.SoundAdjusterStorageWrites = { enqueueStorageWrite };

	function normalizeSiteKey(urlValue) {
		try {
			const url = new URL(urlValue);
			if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

			let hostname = url.hostname.toLowerCase();
			if (hostname.startsWith('www.')) hostname = hostname.slice(4);
			if (!hostname) return null;
			return url.port ? `${hostname}:${url.port}` : hostname;
		} catch (error) {
			return null;
		}
	}

	function profileStorageKey(siteKey) {
		return siteKey ? `${PROFILE_KEY_PREFIX}${siteKey}` : null;
	}

	function normalizeSettings(settings) {
		const stateApi = root.SoundAdjusterPopupState;
		if (stateApi?.normalizeSettings) return stateApi.normalizeSettings(settings);
		return { ...settings };
	}

	function ineligibleResult() {
		return {
			eligible: false,
			siteKey: null,
			remembered: false,
			profile: null
		};
	}

	async function getSiteProfile(storageArea, urlValue, incognito = false) {
		const siteKey = normalizeSiteKey(urlValue);
		if (incognito || !siteKey || !storageArea) return ineligibleResult();

		const key = profileStorageKey(siteKey);
		const stored = await storageArea.get(key);
		const candidate = stored?.[key];
		if (!candidate || candidate.version !== PROFILE_VERSION) {
			return { eligible: true, siteKey, remembered: false, profile: null };
		}

		const profile = {
			version: PROFILE_VERSION,
			siteKey,
			settings: normalizeSettings(candidate.settings),
			updatedAt: Number.isFinite(candidate.updatedAt) ? candidate.updatedAt : 0
		};
		return { eligible: true, siteKey, remembered: true, profile };
	}

	async function listSiteProfiles(storageArea, incognito = false) {
		if (!storageArea || incognito) return { eligible: false, profiles: [] };
		const stored = await storageArea.get(null);
		const profiles = [];
		for (const [key, entry] of Object.entries(stored || {})) {
			if (!key.startsWith(PROFILE_KEY_PREFIX) || entry?.version !== PROFILE_VERSION) continue;
			const siteKey = key.slice(PROFILE_KEY_PREFIX.length);
			if (siteKey) profiles.push({ siteKey, settings: normalizeSettings(entry.settings),
				updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0 });
		}
		profiles.sort((a, b) => a.siteKey.localeCompare(b.siteKey));
		return { eligible: true, profiles };
	}

	// Counts explicit edits and deletes from Settings. Live audio saves compare
	// this, not updatedAt: overlapping shortcuts must not reject one another.
	const editRevisions = new Map();
	function getEditRevision(siteKey) {
		return editRevisions.get(siteKey) || 0;
	}

	// Save audio already applied to a tab. Requests are written in order, so the
	// latest wins. A forgotten site or a newer Settings edit is never overwritten.
	async function updateRememberedSite(storageArea, siteKey, editRevision, settings, incognito = false) {
		if (!storageArea || incognito || !siteKey) return { success: false };
		const key = profileStorageKey(siteKey);
		return enqueueStorageWrite(storageArea, async () => {
			const current = (await storageArea.get(key))?.[key];
			if (current?.version !== PROFILE_VERSION || getEditRevision(siteKey) !== editRevision) {
				return { success: false, conflict: true };
			}
			const previous = Number.isFinite(current.updatedAt) ? current.updatedAt : 0;
			const profile = { version: PROFILE_VERSION, siteKey, settings: normalizeSettings(settings),
				updatedAt: Math.max(Date.now(), previous + 1) };
			await storageArea.set({ [key]: profile });
			return { success: true, profile };
		});
	}

	// Check and write in the same queue as popup saves and bulk clears.
	// A stale editor must never recreate a forgotten site.
	async function changeExistingSite(storageArea, siteKey, updatedAt, settings, incognito = false) {
		if (!storageArea || incognito || !siteKey) return { success: false };
		const key = profileStorageKey(siteKey);
		return enqueueStorageWrite(storageArea, async () => {
			const current = (await storageArea.get(key))?.[key];
			if (current?.version !== PROFILE_VERSION
				|| (Number.isFinite(current.updatedAt) ? current.updatedAt : 0) !== updatedAt) {
				return { success: false, conflict: true };
			}
			if (settings === null) {
				await storageArea.remove(key);
				editRevisions.set(siteKey, getEditRevision(siteKey) + 1);
				return { success: true };
			}
			const profile = { version: PROFILE_VERSION, siteKey, settings: normalizeSettings(settings),
				updatedAt: Math.max(Date.now(), updatedAt + 1) };
			await storageArea.set({ [key]: profile });
			editRevisions.set(siteKey, getEditRevision(siteKey) + 1);
			return { success: true, profile };
		});
	}

	async function saveSiteProfile(storageArea, urlValue, settings, incognito = false, now = Date.now()) {
		const siteKey = normalizeSiteKey(urlValue);
		if (incognito || !siteKey || !storageArea) return ineligibleResult();

		const profile = {
			version: PROFILE_VERSION,
			siteKey,
			settings: normalizeSettings(settings),
			updatedAt: now
		};
		return enqueueStorageWrite(storageArea, async () => {
			await storageArea.set({ [profileStorageKey(siteKey)]: profile });
			return { eligible: true, siteKey, remembered: true, profile };
		});
	}

	async function removeSiteProfile(storageArea, urlValue, incognito = false) {
		const siteKey = normalizeSiteKey(urlValue);
		if (incognito || !siteKey || !storageArea) return ineligibleResult();

		return enqueueStorageWrite(storageArea, async () => {
			await storageArea.remove(profileStorageKey(siteKey));
			return { eligible: true, siteKey, remembered: false, profile: null };
		});
	}

	async function clearAllSiteProfiles(storageArea, incognito = false) {
		if (!storageArea || incognito) return { eligible: false, removed: 0 };
		return enqueueStorageWrite(storageArea, async () => {
			const stored = await storageArea.get(null);
			const keys = Object.keys(stored || {}).filter(key => key.startsWith(PROFILE_KEY_PREFIX));
			if (keys.length) await storageArea.remove(keys);
			return { eligible: true, removed: keys.length };
		});
	}

	async function clearAllAudioData(storageArea, incognito = false) {
		if (!storageArea || incognito) return { eligible: false, removed: 0 };
		return enqueueStorageWrite(storageArea, async () => {
			const stored = await storageArea.get(null);
			const keys = Object.keys(stored || {}).filter(key => (
				key.startsWith(PROFILE_KEY_PREFIX)
				|| key.startsWith('soundAdjuster.namedProfiles.v1.')
				|| key === 'soundAdjuster.siteExceptions.v1'
				|| key === 'soundAdjuster.globalSettings.v1'
			));
			if (keys.length) await storageArea.remove(keys);
			return { eligible: true, removed: keys.length };
		});
	}

	const api = {
		changeExistingSite,
		PROFILE_KEY_PREFIX,
		PROFILE_VERSION,
		clearAllAudioData,
		clearAllSiteProfiles,
		getEditRevision,
		getSiteProfile,
		listSiteProfiles,
		normalizeSiteKey,
		profileStorageKey,
		removeSiteProfile,
		saveSiteProfile,
		updateRememberedSite
	};

	root.SoundAdjusterSiteProfiles = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
