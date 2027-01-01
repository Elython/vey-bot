// Update checks belong to the desktop installation, independent of game logins.
{
  const day = 24 * 60 * 60 * 1000;
  const lastCheckKey = 'veybot:lastUpdateCheck:v1';
  const checkButton = document.getElementById('menuCheckUpdates');
  const dialog = document.getElementById('updateDialog');
  const message = document.getElementById('updateMessage');
  const progress = document.getElementById('updateProgress');
  const dismiss = document.getElementById('btnDismissUpdate');
  const accept = document.getElementById('btnAcceptUpdate');
  let lastCheck = 0;
  let checking = false;
  let applying = false;
  let offer = null;
  let timer;
  try { lastCheck = Number(localStorage.getItem(lastCheckKey)) || 0; } catch { /* Use this session. */ }

  function show(text, action = '') {
    message.textContent = text;
    accept.hidden = !action;
    accept.textContent = action;
    dismiss.disabled = false;
    dismiss.textContent = action ? uiText('Later') : uiText('Close');
    progress.hidden = true;
    if (!dialog.open) dialog.showModal();
  }

  function schedule() {
    clearTimeout(timer);
    const now = Date.now();
    const remaining = lastCheck > 0 && lastCheck <= now ? lastCheck + day - now : 0;
    // Re-evaluate the wall clock after sleep or clock changes.
    timer = setTimeout(() => {
      if (dialog.open || applying || checking) timer = setTimeout(schedule, 60000);
      else if (Date.now() >= lastCheck + day || Date.now() < lastCheck) check(false);
      else schedule();
    }, Math.max(1000, Math.min(remaining, 3600000)));
  }

  async function check(manual) {
    if (applying) return;
    if (manual) show(uiText('Checking for updates…'));
    if (checking) return;
    checking = true;
    offer = null;
    lastCheck = Date.now();
    try { localStorage.setItem(lastCheckKey, String(lastCheck)); } catch { /* Use this session. */ }
    try {
      const result = await window.botAPI.checkForUpdates();
      if (result.error) throw new Error('Check failed');
      if (manual && !dialog.open) return;
      if (result.available) {
        offer = result;
        const versions = uiText('Veybot v{0} is available. You have v{1}.', result.version, result.current);
        const detail = result.canInstall
          ? uiText('Download the update now? Once verified, Veybot will stop the bot, save your session and close to start the installer.')
          : uiText('Open the GitHub release page? Your local files will stay unchanged.');
        show(versions + '\n\n' + detail, result.canInstall ? uiText('Download and install') : uiText('Open release page'));
      } else if (dialog.open) {
        show(uiText('No newer release is available. You have v{0}. The latest public release is v{1}.', result.current, result.version));
      }
    } catch {
      if (dialog.open) show(uiText('Could not check GitHub for updates. Please try again later.'));
    } finally {
      checking = false;
      schedule();
    }
  }

  checkButton.addEventListener('click', () => {
    gearDropdown.classList.remove('show');
    check(true);
  });

  function dismissUpdate() {
    if (dismiss.disabled) return;
    if (!applying) return dialog.close();
    dismiss.disabled = true;
    window.botAPI.cancelUpdate().catch(() => {});
  }
  dismiss.addEventListener('click', dismissUpdate);
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismissUpdate(); });

  accept.addEventListener('click', async () => {
    if (!offer || applying) return;
    applying = true;
    accept.hidden = true;
    dismiss.disabled = true;
    const unsubscribe = window.botAPI.onUpdateProgress(value => {
      if (value === 'installing') {
        dismiss.disabled = true;
        message.textContent = uiText('Update verified. Starting the installer…');
      } else {
        progress.value = value;
        message.textContent = uiText('Downloading v{0}… {1}%', offer.version, value);
      }
    });
    try {
      if (offer.canInstall) {
        message.textContent = uiText('Preparing the update…');
        await flushPendingConfigSaves();
        progress.hidden = false;
        progress.value = 0;
        dismiss.textContent = uiText('Cancel');
        dismiss.disabled = false;
      }
      const result = await window.botAPI.applyUpdate(offer.version);
      if (result.prepared && activeAccount) await performLogout({ skipServer: true });
      if (result.error) throw new Error('Update failed');
      dialog.close();
    } catch {
      show(uiText('Could not complete the update. Please try again from Settings.'));
    } finally {
      unsubscribe();
      applying = false;
    }
  });

  schedule();
}
