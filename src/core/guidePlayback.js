export function setupGuide(player) {
  player.loop=true;
  player.muted=true;
  player.audioMixingMode='mixWithOthers';
  player.keepScreenOnWhilePlaying=false;
}

export function controlGuide(player,action) {
  if (action==='toggle') {
    if (player.playing) player.pause();
    else player.play();
  } else if (action==='replay') {
    player.currentTime=0;
    player.play();
  } else if (action==='speed') {
    player.playbackRate=player.playbackRate===1 ? 0.5 : 1;
  }
  return player.playbackRate;
}
