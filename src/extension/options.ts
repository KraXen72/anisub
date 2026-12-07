import { gmKeyValue } from '../gm.ts';
import { FORGET_QUESTION, SETUP_TOGGLES, Store } from '../store.ts';
import { loadValues } from './gm.ts';

// The extension's settings page: what the Violentmonkey menu offers in the userscript build.

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

loadValues().then(() => showSettings(new Store(gmKeyValue)));

function showSettings(store: Store) {
	const keyInput = element<HTMLInputElement>('key');
	keyInput.value = store.apiKey();
	element('save-key').addEventListener('click', () => {
		store.setApiKey(keyInput.value);
		element('key-status').textContent = 'Saved';
	});

	for (const { key, label } of SETUP_TOGGLES) {
		const checkbox = document.createElement('input');
		checkbox.type = 'checkbox';
		checkbox.checked = Boolean(store.settings()[key]);
		checkbox.addEventListener('change', () => store.updateSettings({ [key]: checkbox.checked }));

		const row = document.createElement('label');
		row.className = 'toggle';
		row.append(checkbox, label[0].toUpperCase() + label.slice(1));
		element('toggles').append(row);
	}

	element('forget').addEventListener('click', () => {
		if (!window.confirm(FORGET_QUESTION)) return;
		store.forgetSeriesData();
		element('forget-status').textContent = 'Forgotten';
	});
}
