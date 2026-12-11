/*
  🔴 A PAGE OR A VIDEO WITHOUT SOUND NEVER STOPS THE MUSIC (owner, 2026-12-10: "all pages I enter while playing music make the
  song stop, even if no audio is playing, and when a video without audio is playing — even if the phone is on mute. A page or
  video without sound shouldn't pause or stop music playing in the background").

  iOS hands the phone's audio to a page as soon as one of its media elements starts — even one with no audio track, or one
  playing at no volume — and the music app stops. Safari's Audio Session API decides that: navigator.audioSession.type
    "ambient"   the page MIXES with other audio (the music keeps playing) and its own sound obeys the silent switch
    "playback"  the page takes the audio over (the music stops) and plays through the silent switch
  So the page starts AMBIENT, and switches to PLAYBACK only while some <video>/<audio> is actually making sound: playing, not
  muted, volume above 0, and with an audio track. When the last one stops, it goes back to ambient.

  Inline in <head> (app/layout.tsx), before any video can start: one capture listener per media event on the document, no
  timers, no polling. Where the API does not exist (not Safari 16.4+) it does nothing at all.
*/
export const AUDIO_SESSION_BOOT_JS = `(function(){try{var s=navigator.audioSession;if(!s||window.__frenzAudioSession)return;window.__frenzAudioSession=1;
function has(m){if(m.tagName==="AUDIO")return true;var t=m.audioTracks;if(t&&typeof t.length==="number")return t.length>0;if(typeof m.mozHasAudio==="boolean")return m.mozHasAudio;if(typeof m.webkitAudioDecodedByteCount==="number"&&m.currentTime>1)return m.webkitAudioDecodedByteCount>0;return m.readyState>=1}
function sound(m){return !m.paused&&!m.ended&&!m.muted&&m.volume>0&&has(m)}
function sync(){var on=false,l=document.querySelectorAll("video,audio");for(var i=0;i<l.length;i++){if(sound(l[i])){on=true;break}}var want=on?"playback":"ambient";if(s.type!==want){try{s.type=want}catch(e){}}}
try{s.type="ambient"}catch(e){}
["play","playing","pause","ended","volumechange","emptied","loadedmetadata","timeupdate"].forEach(function(n){document.addEventListener(n,function(e){if(n==="timeupdate"&&e.target.__fzAs)return;if(n==="timeupdate")e.target.__fzAs=1;sync()},true)});
}catch(e){}})();`;
