function loadSchedulerConfiguration(config) {
  const attackIntervals = config.scheduler?.attackIntervals || {};
  if (inputGateMinDelaySeconds) inputGateMinDelaySeconds.value = ((attackIntervals.gate?.minDelay || 1050) / 1000).toFixed(2);
  if (inputGateMaxDelaySeconds) inputGateMaxDelaySeconds.value = ((attackIntervals.gate?.maxDelay || 1200) / 1000).toFixed(2);
  if (inputDungeonMinDelaySeconds) inputDungeonMinDelaySeconds.value = ((attackIntervals.dungeon?.minDelay || 1000) / 1000).toFixed(2);
  if (inputDungeonMaxDelaySeconds) inputDungeonMaxDelaySeconds.value = ((attackIntervals.dungeon?.maxDelay || 1200) / 1000).toFixed(2);
  if (inputLootScanIntervalMinutes) inputLootScanIntervalMinutes.value = Math.max(1, Number(config.scheduler?.lootScanIntervalMinutes) || 1);
  if (inputTargetScanIntervalSeconds) inputTargetScanIntervalSeconds.value = Math.max(1, Number(config.scheduler?.targetScanIntervalSeconds) || 1);
  if (inputMaxConsecutiveErrors) inputMaxConsecutiveErrors.value = config.safety?.maxConsecutiveErrors ?? 5;
  if (inputErrorRetrySeconds) inputErrorRetrySeconds.value = config.safety?.errorRetrySeconds ?? 2.5;
  savedDryRun = config.safety?.dryRun !== false;
  if (chkDryRun) chkDryRun.checked = savedDryRun;
  renderBotModeState();
}

btnSaveScheduler.addEventListener('click', async () => {
  const gateMinSeconds = Number(inputGateMinDelaySeconds.value);
  const gateMaxSeconds = Number(inputGateMaxDelaySeconds.value);
  const dungeonMinSeconds = Number(inputDungeonMinDelaySeconds.value);
  const dungeonMaxSeconds = Number(inputDungeonMaxDelaySeconds.value);
  const lootScanIntervalMinutes = Number(inputLootScanIntervalMinutes?.value);
  const targetScanIntervalSeconds = Number(inputTargetScanIntervalSeconds?.value);
  const maxConsecutiveErrors = Number(inputMaxConsecutiveErrors?.value);
  const errorRetrySeconds = Number(inputErrorRetrySeconds?.value);
  if (!Number.isInteger(maxConsecutiveErrors) || maxConsecutiveErrors < 1 || maxConsecutiveErrors > 100
    || !Number.isFinite(errorRetrySeconds) || errorRetrySeconds < 0.1 || errorRetrySeconds > 3600) {
    appendLog('ERROR', uiText('Error limit must be 1–100; retry delay must be 0.1–3600 seconds.'));
    return;
  }
  if (![gateMinSeconds, gateMaxSeconds, dungeonMinSeconds, dungeonMaxSeconds].every(Number.isFinite)
    || gateMinSeconds < 1.05 || gateMaxSeconds < gateMinSeconds
    || dungeonMinSeconds < 0.01 || dungeonMaxSeconds < dungeonMinSeconds
    || !Number.isFinite(lootScanIntervalMinutes) || lootScanIntervalMinutes < 1
    || !Number.isFinite(targetScanIntervalSeconds) || targetScanIntervalSeconds < 1) {
    appendLog('ERROR', 'Gate delays require at least 1.05 sec; Dungeon delays require at least 0.01 sec; target rescans require at least 1 second; Lootable scans require at least 1 minute; each maximum must be at least its minimum.');
    return;
  }
  if (!chkDryRun.checked && !confirm(uiText('Enable live actions? The bot will send join, attack, heal, loot, and reaction requests to the game.'))) {
    chkDryRun.checked = true;
    return;
  }
  const result = await updateCanonicalConfig({
    scheduler: {
      attackIntervals: {
        gate: { minDelay: Math.round(gateMinSeconds * 1000), maxDelay: Math.round(gateMaxSeconds * 1000) },
        dungeon: { minDelay: Math.round(dungeonMinSeconds * 1000), maxDelay: Math.round(dungeonMaxSeconds * 1000) },
      },
      lootScanIntervalMinutes: Math.max(1, Math.trunc(lootScanIntervalMinutes)),
      targetScanIntervalSeconds: Math.max(1, Math.trunc(targetScanIntervalSeconds)),
    },
    safety: { dryRun: Boolean(chkDryRun.checked), maxConsecutiveErrors, errorRetrySeconds },
  });
  if (result?.success) {
    loadSchedulerConfiguration(result.config);
    appendLog('INFO', `Attack pacing updated: Gates ${gateMinSeconds}-${gateMaxSeconds}s; Dungeons ${dungeonMinSeconds}-${dungeonMaxSeconds}s (${chkDryRun.checked ? 'dry run' : 'live mode'})`);
    alert(uiText('Bot pacing saved!'));
  } else {
    appendLog('ERROR', result?.error || 'Could not save settings');
  }
});
