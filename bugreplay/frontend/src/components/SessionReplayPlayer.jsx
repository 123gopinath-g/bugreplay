import React, { useEffect, useMemo, useState } from 'react';
import { Play, Pause, RotateCcw, ShieldCheck, AlertCircle, MousePointerClick } from 'lucide-react';

/**
 * Interactive Session Replay Player
 * Reconstructs captured user interactions, cursor path, click ripples, and masked inputs
 * synchronized in real time with Console & Network tracks.
 */
export default function SessionReplayPlayer({ autoPlay, bug, currentMs, onTimeChange }) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  const durationMs = Math.max(4000, bug.replayDurationMs || 9000);
  const interactions = useMemo(
    () => [...(bug.interactions || [])].sort((a, b) => (a.timestampMs || 0) - (b.timestampMs || 0)),
    [bug.interactions]
  );

  useEffect(() => {
    setPlaying(!!autoPlay);
    onTimeChange(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bug.id]);

  useEffect(() => {
    if (!playing) return undefined;
    const stepMs = 80;
    const timer = setInterval(() => {
      onTimeChange((prev) => {
        const next = prev + stepMs * speed;
        if (next >= durationMs) {
          setPlaying(false);
          return durationMs;
        }
        return next;
      });
    }, stepMs);
    return () => clearInterval(timer);
  }, [playing, speed, durationMs, onTimeChange]);

  const activeEvents = interactions.filter((ev) => (ev.timestampMs || 0) <= currentMs);
  const latestEvent = activeEvents[activeEvents.length - 1] || { x: 50, y: 50, type: 'navigate', target: bug.page };
  const inputEvents = activeEvents.filter((ev) => ev.type === 'input');
  const failedAtMs = bug.failedRequest
    ? (bug.networkLogs || []).find((n) => n.status >= 400)?.timestampMs ?? Math.floor(durationMs * 0.72)
    : (bug.consoleLogs||[]).find(e=>e.level==="error")?.timestampMs ?? bug.replayDurationMs ?? durationMs;
  const errorTriggered = currentMs >= failedAtMs && Boolean(bug.failedRequest || bug.errorMessage);
  const isClickMoment = activeEvents.length>0 && latestEvent.type === 'click' && Math.abs(currentMs - (latestEvent.timestampMs || 0)) < 650;

  const fmtTime = (ms) => `${(ms / 1000).toFixed(1)}s`;

  return (
    <div>
      <div className="replay-viewport">
        <div className="replay-chrome-bar">
          <span className="dot-r" />
          <span className="dot-y" />
          <span className="dot-g" />
          <span className="replay-url">
            {bug.page || '/'}
          </span>
          <span className="badge badge-accent" style={{ fontSize: 10 }}>
            <ShieldCheck size={11} /> Masked
          </span>
        </div>

        <div className="replay-wireframe">
          {latestEvent.layout?.length ? latestEvent.layout.map(([kind,x,y,right,bottom],i)=>
            <div key={i} className={'replayBox kind'+kind} style={{position:'absolute',left:x+'%',top:y+'%',width:(right-x)+'%',height:(bottom-y)+'%',background:kind<=4?'#736eff52':'#91a0c32b',border:'1px solid #a8b6ef52',borderRadius:4}}/>
          ) : <span style={{color:'var(--text-muted)'}}>{activeEvents.length?'Click map · No layout recorded':'Waiting for interaction'}</span>}
          {activeEvents.length>0&&<div className="replay-cursor" style={{left:latestEvent.x+'%',top:latestEvent.y+'%'}}/>}
          {isClickMoment && (
            <div
              key={`${latestEvent.timestampMs}`}
              className="replay-ripple"
              style={{
                left: `${latestEvent.x}%`,
                top: `${latestEvent.y}%`,
              }}
            />
          )}
        </div>

        <div className="replay-toast">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {errorTriggered ? (
              <AlertCircle size={13} color="#fb7185" style={{ flexShrink: 0 }} />
            ) : (
              <MousePointerClick size={13} color="#2dd4bf" style={{ flexShrink: 0 }} />
            )}
            {errorTriggered
              ? bug.errorMessage || 'Error triggered'
              : `${latestEvent.type?.toUpperCase()}: ${latestEvent.target || bug.page}`}
          </span>
          <span style={{ color: '#64748b', flexShrink: 0 }}>
            {fmtTime(currentMs)} / {fmtTime(durationMs)}
          </span>
        </div>
      </div>

      <div style={{display:'flex',gap:6,overflowX:'auto',paddingBlock:10}}>
        {interactions.map((ev,i)=><button key={i} className="btn btn-sm" onClick={()=>{setPlaying(false);onTimeChange(ev.timestampMs||0)}}>{fmtTime(ev.timestampMs||0)} · {ev.target||ev.type}</button>)}
        <button className="btn btn-sm" onClick={()=>{setPlaying(false);onTimeChange(Math.min(durationMs,failedAtMs))}}>Jump to error</button>
      </div>
      <div className="replay-controls">
        <button
          id="replay-play-btn"
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => {
            if (currentMs >= durationMs) onTimeChange(0);
            setPlaying((p) => !p);
          }}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
          {playing ? 'Pause' : 'Play'}
        </button>

        <button
          type="button"
          className="btn btn-sm btn-icon"
          title="Restart replay"
          onClick={() => {
            setPlaying(false);
            onTimeChange(0);
          }}
        >
          <RotateCcw size={14} />
        </button>

        <input
          type="range"
          min={0}
          max={durationMs}
          step={50}
          value={currentMs}
          onChange={(e) => {
            setPlaying(false);
            onTimeChange(Number(e.target.value));
          }}
          className="scrubber"
          aria-label="Session replay timeline"
        />

        <button
          type="button"
          className="btn btn-sm mono"
          onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))}
          title="Toggle playback speed"
        >
          {speed}x
        </button>
      </div>

      {bug.rrwebEvents?.length > 0 && (
        <div style={{ marginTop: 10, fontSize: 12, color: 'var(--text-muted)' }}>
          Includes <span className="mono" style={{ color: 'var(--accent)' }}>{bug.rrwebEvents.length}</span> captured rrweb-compatible DOM mutation events.
        </div>
      )}
    </div>
  );
}
