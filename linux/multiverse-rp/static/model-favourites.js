function createModelFavourites({read, write, connection, selectModel, status, saveShared}) {
    const field = document.getElementById('cfg-model');
    const select = document.getElementById('cfg-model-favourites');
    const currentStar = document.getElementById('cfg-model-favourite-toggle');
    const key = 'multiverse_model_favourites_v1';

    function load() {
        try {
            const defaults = document.getElementById('model-favourites-defaults')?.textContent;
            const saved = JSON.parse(read(key) ?? defaults ?? '[]');
            return Array.isArray(saved) ? saved.filter(item =>
                typeof item?.connection === 'string' && typeof item.id === 'string' &&
                typeof item.name === 'string') : [];
        } catch (_) {
            return [];
        }
    }

    let favourites = load();
    const alphabetical = new Intl.Collator('en', {sensitivity: 'base', numeric: true});
    function listFor(scope) {
        return favourites.filter(item => item.connection === scope)
            .sort((a, b) => alphabetical.compare(a.name, b.name));
    }

    const has = id => favourites.some(item => item.connection === connection() && item.id === id);

    function updateStar(button, id) {
        const saved = has(id);
        button.disabled = !id || !connection();
        button.setAttribute('aria-pressed', String(saved));
        button.textContent = saved ? '★' : '☆';
        button.title = saved ? 'Remove from favourites' : 'Add to favourites';
    }

    function render() {
        const saved = listFor(connection());
        const selected = field.value.trim();
        select.replaceChildren(new Option(saved.length ? 'Choose a favourite…' : 'No favourites yet', ''));
        for (const item of saved) {
            const option = new Option(item.name, item.id);
            option.title = item.id;
            select.append(option);
        }
        select.disabled = !saved.length;
        select.value = saved.some(item => item.id === selected) ? selected : '';
        updateStar(currentStar, selected);
        for (const star of document.querySelectorAll('[data-model-favourite]')) {
            updateStar(star, star.dataset.modelFavourite);
        }
    }

    function replaceFavourites(items) {
        const serialized = JSON.stringify(items);
        if (serialized === JSON.stringify(favourites)) return false;
        favourites = items;
        write(key, serialized);
        render();
        return true;
    }

    let updating = false;
    async function toggle(id, name) {
        const scope = connection();
        if (!scope || !id || updating) return;
        const saved = has(id);
        const item = {connection: scope, id, name};
        if (saveShared) {
            updating = true;
            try {
                if (await saveShared({item, starred: !saved})) {
                    status(saved ? 'Removed from shared favourites.' : 'Added to shared favourites.', 'status-good');
                    return;
                }
            } catch (_) {
                status('Could not sync favourites. Reconnect to the server and try again.', 'status-warning');
                return;
            } finally {
                updating = false;
            }
        }
        const next = saved
            ? favourites.filter(item => item.connection !== scope || item.id !== id)
            : [...favourites, {connection: scope, id, name}];
        if (!write(key, JSON.stringify(next))) {
            status('The browser could not save your favourites.', 'status-warning');
            return;
        }
        favourites = next;
        render();
        status(saved ? 'Removed from favourites.' : 'Added to favourites.', 'status-good');
    }

    function catalogStar(model) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'setting-btn secondary';
        button.dataset.modelFavourite = model.id;
        button.setAttribute('aria-label', `Favourite ${model.name}`);
        button.addEventListener('click', () => toggle(model.id, model.name));
        updateStar(button, model.id);
        return button;
    }

    select.addEventListener('change', () => {
        const item = favourites.find(item => item.connection === connection() && item.id === select.value);
        if (item) selectModel(item.id);
        render();
    });
    currentStar.addEventListener('click', () => {
        const id = field.value.trim();
        toggle(id, id);
    });
    field.addEventListener('input', render);
    field.addEventListener('change', render);
    return {render, catalogStar, listFor, replaceFavourites, getFavourites: () => favourites.slice()};
}
