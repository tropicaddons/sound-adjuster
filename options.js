'use strict';

function readPreferredTheme() {
	try {
		return globalThis.localStorage?.getItem('soundAdjusterTheme') || 'dark';
	} catch (error) {
		return 'dark';
	}
}

function applyPreferredTheme() {
	document.documentElement.classList.toggle('light-theme', readPreferredTheme() === 'light');
}

applyPreferredTheme();
globalThis.addEventListener('storage', event => {
	if (event.key === 'soundAdjusterTheme') applyPreferredTheme();
});
document.addEventListener('visibilitychange', () => {
	if (!document.hidden) {
		applyPreferredTheme();
		loadShortcutLabels();
	}
});

const exceptionsList = document.querySelector('.exceptions-list');
const emptyMessage = document.querySelector('.empty-message');
const clearButton = document.querySelector('.clear-button');
const statusText = document.querySelector('.options-status');
const defaultsEnabled = document.querySelector('.defaults-enabled');
const defaultsFields = document.querySelector('.defaults-fields');
const defaultGain = document.querySelector('.default-gain');
const defaultPan = document.querySelector('.default-pan');
const defaultPreset = document.querySelector('.default-preset');
const defaultMono = document.querySelector('.default-mono');
const defaultFlip = document.querySelector('.default-flip');
const saveDefaultsButton = document.querySelector('.save-defaults');
const defaultsStatus = document.querySelector('.defaults-status');
const editShortcutsButton = document.querySelector('.edit-shortcuts');
const showSupportButton = document.querySelector('.show-support-button');
const supportPreferenceStatus = document.querySelector('.support-preference-status');
const SUPPORT_BUTTON_KEY = 'soundAdjuster.showSupportButton';
const POWER_BUTTON_KEY = 'soundAdjuster.showPowerButton';
const showPowerButton = document.querySelector('.show-power-button');
const powerPreferenceStatus = document.querySelector('.power-preference-status');
const optionsIncognito = browser.extension?.inIncognitoContext;
const audioDataUnavailable = optionsIncognito !== false;
const clearAudioDataButton = document.querySelector('.clear-audio-data');
const audioDataStatus = document.querySelector('.audio-data-status');

async function sendOptionsMessage(action, details = {}) {
	if (typeof optionsIncognito !== 'boolean' || optionsIncognito) {
		throw new Error('Saved audio data is unavailable in private windows');
	}
	const result = await browser.runtime.sendMessage({ action, ...details, incognito: optionsIncognito });
	if (result?.conflict) throw new Error('site-conflict');
	if (!result || typeof result !== 'object' || result.success === false) throw new Error(result?.error || 'Request was rejected');
	return result;
}

if (audioDataUnavailable) {
	document.querySelectorAll('[data-audio-data] input, [data-audio-data] select, [data-audio-data] button')
		.forEach(control => { control.disabled = true; });
	audioDataStatus.textContent = 'Saved audio data is unavailable in private windows. Open settings in a regular window to manage it.';
}

async function loadSupportPreference() {
	try {
		const stored = await browser.storage.local.get(SUPPORT_BUTTON_KEY);
		showSupportButton.checked = stored[SUPPORT_BUTTON_KEY] !== false;
	} catch (error) {
		supportPreferenceStatus.textContent = 'Couldn’t load the support button preference.';
	}
}

showSupportButton.addEventListener('change', async () => {
	const requested = showSupportButton.checked;
	showSupportButton.disabled = true;
	try {
		await browser.storage.local.set({ [SUPPORT_BUTTON_KEY]: requested });
		supportPreferenceStatus.textContent = requested ? 'Support button shown.' : 'Support button hidden.';
	} catch (error) {
		showSupportButton.checked = !requested;
		supportPreferenceStatus.textContent = 'Couldn’t save the support button preference.';
	} finally {
		showSupportButton.disabled = false;
	}
});

async function loadPowerButtonPreference() {
	try {
		const stored = await browser.storage.local.get(POWER_BUTTON_KEY);
		showPowerButton.checked = stored[POWER_BUTTON_KEY] !== false;
	} catch (error) {
		powerPreferenceStatus.textContent = 'Couldn’t load the power button preference.';
	} finally {
		showPowerButton.disabled = false;
	}
}

showPowerButton.addEventListener('change', async () => {
	const requested = showPowerButton.checked;
	showPowerButton.disabled = true;
	try {
		await browser.storage.local.set({ [POWER_BUTTON_KEY]: requested });
		powerPreferenceStatus.textContent = requested ? 'Power button shown.' : 'Power button hidden.';
	} catch (error) {
		showPowerButton.checked = !requested;
		powerPreferenceStatus.textContent = 'Couldn’t save the power button preference.';
	} finally {
		showPowerButton.disabled = false;
	}
});

const equalizerPresets = {
	flat: { eqBass: 0, eqLowMid: 0, eqMid: 0, eqHighMid: 0, eqTreble: 0 },
	rock: { eqBass: 4, eqLowMid: 2, eqMid: -1, eqHighMid: 2, eqTreble: 3 },
	pop: { eqBass: 2, eqLowMid: 1, eqMid: 3, eqHighMid: 2, eqTreble: 1 },
	classical: { eqBass: 3, eqLowMid: 2, eqMid: -1, eqHighMid: -2, eqTreble: 2 },
	jazz: { eqBass: 3, eqLowMid: 1, eqMid: -1, eqHighMid: 1, eqTreble: 2 },
	bassBoost: { eqBass: 6, eqLowMid: 3, eqMid: -2, eqHighMid: -1, eqTreble: 0 },
	vocal: { eqBass: -2, eqLowMid: 3, eqMid: 5, eqHighMid: 3, eqTreble: -1 },
	dance: { eqBass: 5, eqLowMid: 2, eqMid: 1, eqHighMid: 4, eqTreble: 4 }
};
const { normalizeSettings } = globalThis.SoundAdjusterPopupState;
let loadedGlobalSettings = normalizeSettings({});
let loadedDefaultsEnabled = false;

function setDefaultsStatus(text, state = 'idle') {
	defaultsStatus.textContent = text;
	defaultsStatus.dataset.state = state;
}

function matchingPreset(settings) {
	for (const [name, preset] of Object.entries(equalizerPresets)) {
		if (Object.entries(preset).every(([key, value]) => settings[key] === value)) return name;
	}
	return 'custom';
}

function updateDefaultsAvailability() {
	defaultsFields.classList.toggle('is-disabled', !defaultsEnabled.checked);
	defaultsFields.querySelectorAll('input, select').forEach(control => {
		control.disabled = audioDataUnavailable || !defaultsEnabled.checked;
	});
}

function renderGlobalSettings(result) {
	const settings = normalizeSettings(result?.settings || {});
	loadedGlobalSettings = settings;
	loadedDefaultsEnabled = result?.enabled === true;
	defaultsEnabled.checked = result?.enabled === true;
	defaultGain.value = String(settings.gain);
	defaultPan.value = String(settings.pan);
	defaultMono.checked = settings.mono;
	defaultFlip.checked = settings.flip;
	defaultPreset.value = matchingPreset(settings);
	updateDefaultsAvailability();
}

async function loadGlobalSettings(preserveEdits = false) {
	// Notifications must not replace an unfinished defaults form, including
	// edits made while the asynchronous storage read is in flight.
	const before = JSON.stringify({ enabled: loadedDefaultsEnabled, settings: loadedGlobalSettings });
	const edited = () => JSON.stringify({ enabled: defaultsEnabled.checked, settings: readGlobalSettings() }) !== before;
	if (preserveEdits && edited()) return;
	if (audioDataUnavailable) {
		renderGlobalSettings({ enabled: false });
		setDefaultsStatus('Saved defaults are unavailable in private windows.');
		return;
	}
	try {
		const result = await sendOptionsMessage('getGlobalSettings');
		if (preserveEdits && edited()) return;
		renderGlobalSettings(result);
	} catch (error) {
		console.warn('Unable to load default audio settings:', error);
		setDefaultsStatus('Couldn’t load default settings.', 'error');
	}
}

function readGlobalSettings() {
	const preset = equalizerPresets[defaultPreset.value] || {
		eqBass: loadedGlobalSettings.eqBass,
		eqLowMid: loadedGlobalSettings.eqLowMid,
		eqMid: loadedGlobalSettings.eqMid,
		eqHighMid: loadedGlobalSettings.eqHighMid,
		eqTreble: loadedGlobalSettings.eqTreble
	};
	return normalizeSettings({
		gain: defaultGain.value,
		pan: defaultPan.value,
		mono: defaultMono.checked,
		flip: defaultFlip.checked,
		...preset
	});
}

for (const control of [defaultGain, defaultPan, defaultPreset, defaultMono, defaultFlip]) {
	control.addEventListener('input', () => setDefaultsStatus('Unsaved changes.'));
	control.addEventListener('change', () => setDefaultsStatus('Unsaved changes.'));
}

async function loadShortcutLabels() {
	try {
		const commands = await browser.commands.getAll();
		for (const command of commands) {
			const row = document.querySelector(`[data-command="${command.name}"]`);
			if (row) row.querySelector('kbd').textContent = command.shortcut || 'Not set';
		}
	} catch (error) {
		console.warn('Unable to load keyboard shortcuts:', error);
	}
}

function setStatus(text, state = 'idle') {
	statusText.textContent = text;
	statusText.dataset.state = state;
}

const siteSearch = document.querySelector('.site-search');
const rememberedList = document.querySelector('.remembered-list');
const rememberedStatus = document.querySelector('.remembered-status');
let rememberedRequest = 0;

const siteDialog = document.querySelector('.site-dialog');
const siteForm = siteDialog.querySelector('form');
const siteFields = siteForm.querySelector('fieldset');
const siteFeedback = document.querySelector('.site-feedback');
const siteError = siteForm.querySelector('.site-error');
const siteConfirm = siteForm.querySelector('.confirm-site');
const siteCancel = siteForm.querySelector('.cancel-site');
const siteControls = siteForm.elements;
const siteBands = { eqBass: '250 Hz', eqLowMid: '500 Hz', eqMid: '2 kHz', eqHighMid: '6 kHz', eqTreble: '8 kHz' };
let editingSite = null;

siteControls.preset.append(...Array.from(defaultPreset.options, option => option.cloneNode(true)));
for (const [key, label] of Object.entries(siteBands)) {
	const field = document.createElement('label');
	const number = document.createElement('input');
	Object.assign(number, { name: key, type: 'number', min: -20, max: 20, step: 'any', required: true });
	number.setAttribute('aria-label', `${label} (dB)`);
	field.append(label, number);
	siteForm.querySelector('.site-eq').append(field);
}

function readSiteForm() {
	const settings = { gain: siteControls.gain.valueAsNumber, pan: siteControls.pan.valueAsNumber,
		mono: siteControls.mono.checked, flip: siteControls.flip.checked };
	for (const key of Object.keys(siteBands)) settings[key] = siteControls[key].valueAsNumber;
	return settings;
}

siteControls.preset.addEventListener('change', () => {
	const preset = equalizerPresets[siteControls.preset.value];
	if (preset) for (const [key, value] of Object.entries(preset)) siteControls[key].value = value;
});
siteForm.querySelector('.site-eq').addEventListener('input', () => {
	siteControls.preset.value = matchingPreset(readSiteForm());
});

function openSiteDialog(profile, deleting) {
	editingSite = { profile, deleting };
	siteFeedback.textContent = '';
	siteError.textContent = '';
	siteDialog.classList.toggle('deleting', deleting);
	siteForm.querySelector('h2').textContent = deleting ? `Delete settings for ${profile.siteKey}?` : `Edit ${profile.siteKey}`;
	siteForm.querySelector('.site-description').textContent = deleting
		? 'This turns off Remember for this site. Audio in open tabs stays unchanged until reload.'
		: 'Saving updates open tabs where Sound Adjuster is enabled. EQ values are in dB.';
	siteFields.hidden = siteFields.disabled = deleting;
	siteConfirm.textContent = deleting ? 'Delete' : 'Save';
	siteConfirm.disabled = false;
	if (!deleting) {
		const { settings } = profile;
		for (const key of ['gain', 'pan', ...Object.keys(siteBands)]) siteControls[key].value = settings[key];
		for (const key of ['mono', 'flip']) siteControls[key].checked = settings[key];
		siteControls.preset.value = matchingPreset(settings);
	}
	siteDialog.showModal();
	(deleting ? siteCancel : siteControls.gain).focus();
}

siteCancel.addEventListener('click', () => siteDialog.close());
siteDialog.addEventListener('cancel', event => { if (siteCancel.disabled) event.preventDefault(); });
siteForm.addEventListener('submit', async event => {
	event.preventDefault();
	if (!editingSite || siteConfirm.disabled) return;
	const { profile: { siteKey, updatedAt }, deleting } = editingSite;
	siteCancel.disabled = siteConfirm.disabled = true;
	siteError.textContent = '';
	let conflict = false;
	try {
		const result = await sendOptionsMessage(deleting ? 'deleteSiteProfile' : 'editSiteProfile', {
			siteKey, updatedAt, ...(!deleting && { settings: readSiteForm() })
		});
		siteDialog.close();
		await loadRememberedSites();
		siteFeedback.textContent = deleting ? `Deleted saved settings for ${siteKey}.`
			: result.reload ? `Saved ${siteKey}. Reload any tabs that didn’t update.`
			: result.paused ? `Saved ${siteKey}. Processing is off in some or all tabs.`
			: result.appliedTabs ? `Saved ${siteKey} and updated open tabs.` : `Saved ${siteKey}.`;
	} catch (error) {
		conflict = error.message === 'site-conflict';
		siteError.textContent = conflict ? 'This entry changed or was removed. Cancel and reopen it to review the latest settings.'
			: 'Couldn’t update this site. Try again.';
		if (conflict) await loadRememberedSites();
	} finally {
		siteCancel.disabled = false;
		siteConfirm.disabled = conflict;
	}
});

function siteRow(profile) {
	const { siteKey, settings } = profile;
	const row = document.createElement('details');
	row.dataset.site = siteKey;
	const summary = document.createElement('summary');
	const name = document.createElement('strong');
	name.textContent = siteKey;
	const preset = defaultPreset.querySelector(`option[value="${matchingPreset(settings)}"]`);
	const eq = document.createElement('span');
	eq.textContent = preset.textContent;
	const gain = document.createElement('b');
	gain.textContent = `${settings.gain.toFixed(2)}×`;
	summary.append(name, eq, gain);

	const pan = settings.pan === 0 ? 'Center'
		: `${Math.round(Math.abs(settings.pan) * 100)}% ${settings.pan < 0 ? 'left' : 'right'}`;
	const channels = document.createElement('p');
	channels.textContent = `Pan: ${pan} · Mono: ${settings.mono ? 'On' : 'Off'} · Flip L/R: ${settings.flip ? 'On' : 'Off'}`;
	const bands = document.createElement('dl');
	for (const [key, label] of Object.entries(siteBands)) {
		const value = settings[key];
		const band = document.createElement('div');
		const frequency = document.createElement('dt');
		const level = document.createElement('dd');
		frequency.textContent = label;
		level.textContent = `${value > 0 ? '+' : ''}${value} dB`;
		band.append(frequency, level);
		bands.append(band);
	}
	const actions = document.createElement('div');
	actions.className = 'site-actions';
	for (const action of ['Edit', 'Delete']) {
		const button = document.createElement('button');
		button.type = 'button';
		button.textContent = action;
		button.setAttribute('aria-label', `${action} ${siteKey}`);
		button.addEventListener('click', () => openSiteDialog(profile, action === 'Delete'));
		actions.append(button);
	}
	row.append(summary, channels, bands, actions);
	return row;
}

function filterRememberedSites() {
	const query = siteSearch.value.trim().toLowerCase();
	let count = 0;
	for (const row of rememberedList.children) {
		row.hidden = !row.dataset.site.includes(query);
		if (!row.hidden) count++;
	}
	const total = rememberedList.childElementCount;
	rememberedStatus.textContent = !total ? 'No sites saved yet. Turn on Remember in the popup to save a site.'
		: !count ? 'No matching sites.'
		: query ? `${count} of ${total} sites` : `${total} saved ${total === 1 ? 'site' : 'sites'}`;
}

async function loadRememberedSites() {
	if (audioDataUnavailable) {
		rememberedStatus.textContent = 'Saved sites are unavailable in private windows.';
		return;
	}
	const request = ++rememberedRequest;
	try {
		const { profiles } = await sendOptionsMessage('listSiteProfiles');
		if (request !== rememberedRequest) return;
		const expanded = new Set(Array.from(rememberedList.querySelectorAll('details[open]'), row => row.dataset.site));
		const focused = document.activeElement?.closest('.remembered-list details')?.dataset.site;
		const rows = profiles.map(profile => {
			const row = siteRow(profile);
			row.open = expanded.has(profile.siteKey);
			return row;
		});
		rememberedList.replaceChildren(...rows);
		siteSearch.hidden = rows.length === 0;
		if (!rows.length) siteSearch.value = '';
		filterRememberedSites();
		if (focused) rows.find(row => row.dataset.site === focused)?.querySelector('summary').focus({ preventScroll: true });
	} catch {
		if (request !== rememberedRequest) return;
		rememberedList.replaceChildren();
		siteSearch.hidden = true;
		rememberedStatus.textContent = 'Couldn’t load saved sites. Reload settings to try again.';
	}
}

siteSearch.addEventListener('input', filterRememberedSites);

async function loadExceptions() {
	if (audioDataUnavailable) {
		renderExceptions([]);
		setStatus('Saved disabled sites are unavailable in private windows.');
		return;
	}
	try {
		const result = await sendOptionsMessage('listSiteExceptions');
		renderExceptions(result?.sites || []);
		setStatus('');
	} catch (error) {
		console.warn('Unable to load site exceptions:', error);
		setStatus('Couldn’t load site exceptions.', 'error');
	}
}

async function removeException(siteKey, button) {
	button.disabled = true;
	try {
		const result = await sendOptionsMessage('removeSiteExceptionByKey', {
			siteKey
		});
		renderExceptions(result?.sites || []);
		setStatus(`${siteKey} was enabled. Reload an open tab to reconnect Sound Adjuster.`);
	} catch (error) {
		console.warn('Unable to remove the site exception:', error);
		button.disabled = false;
		setStatus(`Couldn’t enable ${siteKey}.`, 'error');
	}
}

function renderExceptions(sites) {
	exceptionsList.replaceChildren();
	emptyMessage.hidden = sites.length !== 0;
	clearButton.hidden = sites.length === 0;

	for (const siteKey of sites) {
		const row = document.createElement('li');
		row.className = 'exception-row';

		const label = document.createElement('span');
		label.className = 'site-key';
		label.textContent = siteKey;
		label.title = siteKey;

		const removeButton = document.createElement('button');
		removeButton.type = 'button';
		removeButton.className = 'remove-button';
		removeButton.textContent = 'Remove';
		removeButton.setAttribute('aria-label', `Remove ${siteKey} from site exceptions`);
		removeButton.addEventListener('click', () => removeException(siteKey, removeButton));

		row.append(label, removeButton);
		exceptionsList.appendChild(row);
	}
}

clearButton.addEventListener('click', async () => {
	if (!confirm('Enable Sound Adjuster on every disabled site?')) return;
	clearButton.disabled = true;
	try {
		await sendOptionsMessage('clearSiteExceptions');
		renderExceptions([]);
		setStatus('All site exceptions were removed. Reload open tabs to reconnect Sound Adjuster.');
	} catch (error) {
		console.warn('Unable to clear site exceptions:', error);
		setStatus('Couldn’t clear site exceptions.', 'error');
	} finally {
		clearButton.disabled = false;
	}
});

defaultsEnabled.addEventListener('change', async () => {
	const enabled = defaultsEnabled.checked;
	const previous = { enabled: loadedDefaultsEnabled, settings: loadedGlobalSettings };
	updateDefaultsAvailability();
	defaultsEnabled.disabled = true;
	saveDefaultsButton.disabled = true;
	setDefaultsStatus('Saving…');
	try {
		const result = await sendOptionsMessage('saveGlobalSettings', {
			enabled,
			settings: readGlobalSettings()
		});
		renderGlobalSettings(result);
		setDefaultsStatus(result?.enabled ? 'Defaults saved.' : 'Global defaults are off.');
	} catch (error) {
		console.warn('Unable to change default audio availability:', error);
		renderGlobalSettings(previous);
		setDefaultsStatus('Couldn’t save default settings.', 'error');
	} finally {
		defaultsEnabled.disabled = audioDataUnavailable;
		saveDefaultsButton.disabled = audioDataUnavailable;
	}
});
saveDefaultsButton.addEventListener('click', async () => {
	defaultsEnabled.disabled = true;
	saveDefaultsButton.disabled = true;
	setDefaultsStatus('Saving…');
	try {
		const result = await sendOptionsMessage('saveGlobalSettings', {
			enabled: defaultsEnabled.checked,
			settings: readGlobalSettings()
		});
		renderGlobalSettings(result);
		setDefaultsStatus(result?.enabled ? 'Defaults saved.' : 'Global defaults are off.');
	} catch (error) {
		console.warn('Unable to save default audio settings:', error);
		setDefaultsStatus('Couldn’t save default settings.', 'error');
	} finally {
		defaultsEnabled.disabled = audioDataUnavailable;
		saveDefaultsButton.disabled = audioDataUnavailable;
	}
});

clearAudioDataButton.addEventListener('click', async () => {
	if (audioDataUnavailable || !confirm('Clear all remembered sites, named profiles, disabled sites and global audio defaults? Your appearance preferences will stay.')) return;
	clearAudioDataButton.disabled = true;
	try {
		await sendOptionsMessage('clearAudioData');
		await Promise.all([loadGlobalSettings(), loadExceptions(), loadRememberedSites()]);
		audioDataStatus.textContent = 'Saved audio data cleared. Reload open tabs to use the original audio settings.';
	} catch (error) {
		audioDataStatus.textContent = 'Couldn’t clear saved audio data.';
	} finally {
		clearAudioDataButton.disabled = audioDataUnavailable;
	}
});

editShortcutsButton.addEventListener('click', async () => {
	try {
		await browser.commands.openShortcutSettings();
	} catch (error) {
		console.warn('Unable to open Firefox shortcut settings:', error);
	}
});

browser.storage.onChanged.addListener((changes, areaName) => {
	if (areaName !== 'local') return;
	if (changes['soundAdjuster.siteExceptions.v1']) loadExceptions();
	if (changes['soundAdjuster.globalSettings.v1']) loadGlobalSettings(true);
	if (changes[SUPPORT_BUTTON_KEY]) loadSupportPreference();
	if (changes[POWER_BUTTON_KEY]) loadPowerButtonPreference();
});

browser.runtime.onMessage.addListener((message, sender) => {
	if (sender.id !== browser.runtime.id || sender.tab || message?.action !== 'audioDataChanged') return undefined;
	loadRememberedSites();
	loadExceptions();
	loadGlobalSettings(true);
	return undefined;
});

loadRememberedSites();
loadExceptions();
loadGlobalSettings();
loadShortcutLabels();
loadSupportPreference();
loadPowerButtonPreference();
