import Team from './components/Team';
import Overview from './components/Overview';
import '@fontsource-variable/plus-jakarta-sans/index.css';
import './studio.css';
import './aurora.css';
import {listen} from './feedback';
import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  Users,
  TerminalSquare,
  LayoutDashboard,
  Layers,
  Radio,
  Chrome,
  Settings,
  Search,
  Sun,
  Moon,
  LogOut,
  Plus,
  Menu,
  X,
  Sparkles,
  PlayCircle,
  CheckCircle2,
  AlertCircle,
  FolderKanban,
} from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { api, bugApi } from './api/client';
import AuthScreen from './components/AuthScreen';
import BugDetailView from './components/BugDetailView';
import ClustersView from './components/ClustersView';
import CaptureSandbox from './components/CaptureSandbox';
import ExtensionGuideView from './components/ExtensionGuideView';
import ConnectGitHub,{finishGitHub} from './components/ConnectGitHub';
import BrowserAlerts, {disableAlerts} from './components/BrowserAlerts';
import SettingsView from './components/SettingsView';
import NewProjectModal from './components/NewProjectModal';


export default function App() {
  useEffect(listen,[]);
  const {user} = useAuth();
  return <Dashboard key={user?.id || 'guest'} />;
}

function Dashboard() {
  const { user, loading: authLoading, logout } = useAuth();
  const [theme, setTheme] = useState(() => localStorage.getItem('bugreplay_theme') || 'dark');
  const [invite,setInvite]=useState(()=>window.location.hash.match(/^#join=([a-f0-9]{24})\.([a-f0-9]{64})$/));
  const [teamLink]=useState(()=>location.hash.match(/^#team=([a-f0-9]{24})\.([a-f0-9]{24})$/));
  const [confirmation,setConfirmation]=useState(()=>location.hash.match(/^#alerts=([a-f0-9]{64})$/)?.[1]);
  const [view, setView] = useState(invite||teamLink?'team':confirmation?'settings':'dashboard'); // dashboard | clusters | sandbox | sdk | settings | detail
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [projects, setProjects] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState('');
  const [bugs, setBugs] = useState([]);
  const [stats, setStats] = useState({ total: 0, unresolved: 0, resolved: 0, verified: 0, highPriorityOpen: 0, clusters: 0 });
  const [clusters, setClusters] = useState([]);
  const [selectedBug, setSelectedBug] = useState(null);


  const [showNewProject, setShowNewProject] = useState(false);
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('bugreplay_theme', theme);
  }, [theme]);

  const notify = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3200);
  }, []);

  const loadProjects = useCallback(async () => {
    const res = await bugApi.listProjects();
    setProjects(res.projects);
    setActiveProjectId((curr) => curr || res.projects[0]?.id || '');
  }, []);

  useEffect(()=>{
    if(!user)return;
    finishGitHub()?.then(project=>{
      setActiveProjectId(project);
      setView('settings');
    }).catch(()=>{setView('settings');notify('GitHub authorization expired or was cancelled. Try again.','danger');});
  },[user]);

  const generation=useRef(0);
  const snapshot=useRef(null);
  const [syncState,setSyncState]=useState('Connecting');
  const loadBugsAndClusters = useCallback(async (background=false) => {
    if (!user || !activeProjectId) return;
    const ticket=++generation.current;
    const previous=snapshot.current;
    try {
      const result=await bugApi.listBugs({projectId:activeProjectId,
        since:background===true ? previous?.revision : undefined});
      if(ticket!==generation.current)return;
      setSyncState('Auto · 4s');
      if(result.unchanged)return;
      if(previous && background===true){
        const added=result.bugs.filter(b=>!previous.ids.has(b.id));
        const returned=added.find(b=>b.regressionOf && !previous.episodes.has(b.regressionOf));
        if(returned)notify('Possible regression · '+returned.code);
        else if(added.length)notify(added.length===1?'New report · '+added[0].code:added.length+' new reports');
      }
      snapshot.current={revision:result.revision,ids:new Set(result.bugs.map(b=>b.id)),episodes:new Set(result.bugs.map(b=>b.regressionOf))};
      setBugs(result.bugs);
      setStats(result.stats);
      setClusters(result.clusters);
    } catch(error){
      if(ticket===generation.current)setSyncState('Retrying');
      if(background!==true)throw error;
    }
  }, [user, activeProjectId,notify]);

  useEffect(() => {
    if (user) {
      loadProjects().catch(() => notify('Could not reach BugReplay backend on port 4000', 'danger'));
    }
  }, [user, loadProjects, notify]);

  useEffect(() => {
    snapshot.current=null;
    setBugs([]);setClusters([]);
    setStats({total:0,unresolved:0,resolved:0,verified:0,highPriorityOpen:0,clusters:0});
    if(!user || !activeProjectId)return;
    setSyncState('Connecting');
    let busy=false;
    async function sync(){
      if(document.hidden || busy)return;
      busy=true;
      try{await loadBugsAndClusters(true);}finally{busy=false;}
    }
    sync();
    const timer=setInterval(sync,4000);
    document.addEventListener('visibilitychange',sync);
    return ()=>{
      generation.current++;
      clearInterval(timer);
      document.removeEventListener('visibilitychange',sync);
    };
  }, [user,activeProjectId,loadBugsAndClusters]);

  const [autoPlay,setAutoPlay]=useState(false);
  useEffect(()=>{
    if(view==='detail' && autoPlay) document.querySelector('.detail-grid')?.scrollIntoView();
    else window.scrollTo(0,0);
  },[view,autoPlay]);
  async function openBugDetail(bugOrId,play=false) {
    
    try {
      const id = typeof bugOrId === 'string' ? bugOrId : bugOrId.id;
      const res = await bugApi.getBug(id);
      if(res.bug.projectId)setActiveProjectId(res.bug.projectId);
      setAutoPlay(play===true);setSelectedBug(res.bug);
      setView('detail');
      setSidebarOpen(false);
    } catch {
      notify('Could not load bug report details', 'danger');
    }
  }

  useEffect(()=>{
    if(!user || !projects.length)return;
    const match=window.location.hash.match(/^#report=([a-zA-Z0-9_-]{1,100})$/);
    if(!match)return;
    window.history.replaceState(null,'',window.location.pathname+window.location.search);
    openBugDetail(match[1]);
  },[user,projects]);

  if (authLoading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
        Loading BugReplay...
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0];
  const navItems = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, badge: stats.unresolved, badgeType: stats.unresolved > 0 ? 'danger' : '' },
    { id: 'clusters', label: 'Clusters', icon: Layers, badge: stats.clusters },
    { id: 'sandbox', label: 'Live Sandbox', icon: Radio },
    { id: 'sdk', label: 'SDK & Extension', icon: Chrome },
    { id: 'team', label: 'Team', icon: Users },
    { id: 'settings', label: 'Plans & Settings', icon: Settings },
  ];

  const initials = (user.name || 'BR')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className={'app-shell '+(view==='dashboard'?'home':'')}>
      {sidebarOpen && <button className="veil" aria-label="Close menu" onClick={()=>setSidebarOpen(false)}/>}
      <nav className="mobileBar" aria-label="Workspace tabs">
        {navItems.map(({id,label,icon:Icon},i)=><button key={id} aria-label={label} aria-current={id===(view==='detail'?'dashboard':view)?'page':undefined}
          onClick={()=>{setView(id);setSidebarOpen(false);window.scrollTo(0,0);}}>
          <Icon size={20}/>{['Overview','Clusters','Capture','SDK','Team','Settings'][i]}</button>)}
      </nav>
      {/* Sidebar */}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">
            <TerminalSquare size={22} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="brand-title">BugReplay</div>
            <div className="brand-sub">GFORNEX TECHNOLOGIES</div>
          </div>
          <button type="button" className="btn btn-ghost btn-icon mobile-menu-btn" aria-label="Close sidebar" onClick={() => setSidebarOpen(false)}>
            <X size={16} />
          </button>
        </div>

        <div className="nav-section-label">Project</div>
        <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
          <select
            className="select"
            style={{ padding: '7px 10px', fontSize: 12.5 }}
            value={activeProjectId}
            onChange={(e) => {
              setActiveProjectId(e.target.value);setSidebarOpen(false);
              setView('dashboard');
            }}
            aria-label="Active project"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <button type="button" className="btn btn-icon" title="New project" onClick={() => setShowNewProject(true)}>
            <Plus size={15} />
          </button>
        </div>

        <div className="nav-section-label">Workspace</div>
        <nav>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.id || (view === 'detail' && item.id === 'dashboard');
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${active ? 'active' : ''}`}
                onClick={() => {
                  setView(item.id);
                  setSidebarOpen(false);
                }}
              >
                <Icon size={16} />
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span className={`nav-badge ${item.badgeType || ''}`}>{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="user-pill">
            <div className="avatar">{initials}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.name}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.email}</div>
            </div>
            <button type="button" className="btn btn-ghost btn-icon" title="Sign out" onClick={()=>disableAlerts().catch(()=>{}).finally(logout)}>
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button type="button" className="btn btn-ghost btn-icon mobile-menu-btn" aria-label="Open menu" onClick={() => setSidebarOpen(true)}>
              <Menu size={18} />
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <FolderKanban size={16} color="var(--text-muted)" />
              <span style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {view==='team'?'Team workspace':activeProject?.name || 'Workspace'}
              </span>
              {view!=='team' && activeProject && (
                <span className="badge badge-neutral mono env">{activeProject.environment}</span>
              )}
            </div>
          </div>

          <div className="topbar-right">
            {view!=='team' && <button
              type="button"
              className="btn btn-primary capture" aria-label="Capture bug"
              onClick={() => setView('sandbox')}
            >
              <Plus size={16} /> Capture bug
            </button>}
            <button
              type="button"
              className="btn btn-icon"
              title="Toggle dark/light theme"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </header>

        <main className="page-content">
          {view==='team' && <Team user={user} initial={teamLink?.[1]||activeProjectId} linkedBug={teamLink?.[2]} open={openBugDetail} invite={invite} clearInvite={()=>{
            setInvite(null);
            window.history.replaceState(null,'',window.location.pathname+window.location.search);
          }}/>}
          {view === 'dashboard' && <Overview clusters={clusters} syncState={syncState} key={activeProjectId} user={user} project={activeProject} bugs={bugs} stats={stats}
            open={openBugDetail} menu={()=>setSidebarOpen(true)} create={()=>setShowNewProject(true)} refresh={loadBugsAndClusters} notify={notify} go={setView} />}

          {view === 'detail' && selectedBug && (
            <BugDetailView
              key={selectedBug.id} autoPlay={autoPlay} bug={selectedBug}
              checkOrigin={projects.find(p=>p.id===selectedBug.projectId)?.sdkOrigin}
              reports={bugs}
              previous={bugs.find(b=>b.id===selectedBug.regressionOf && b.projectId===selectedBug.projectId)}
              openPrevious={openBugDetail}
              defaultRepo={activeProject?.repoUrl}
              onBack={() => {
                setView('dashboard');
                loadBugsAndClusters();
              }}
              onUpdated={(updated) => {
                setSelectedBug(updated);
                loadBugsAndClusters();
              }}
              onDeleted={() => {
                setSelectedBug(null);
                setView('dashboard');
                loadBugsAndClusters();
              }}
              notify={notify}
            />
          )}

          {view === 'clusters' && (
            <ClustersView clusters={clusters} onSelectBug={openBugDetail} saveImpact={async(id,rule)=>{
              await api.put('/bugs/'+encodeURIComponent(id)+'/impact',{rule});
              await loadBugsAndClusters();
            }} />
          )}

          {view === 'sandbox' && (
            <CaptureSandbox
              activeProject={activeProject}
              notify={notify}
              onBugCaptured={(bug, openNow) => {
                loadBugsAndClusters();
                if (openNow) {
                  setAutoPlay(false);setSelectedBug(bug);
                  setView('detail');
                }
              }}
            />
          )}

          {view === 'sdk' && (
            <ExtensionGuideView activeProject={activeProject} notify={notify}
              onOrigin={(id,sdkOrigin)=>setProjects(list=>list.map(p=>p.id===id?{...p,sdkOrigin}:p))} />
          )}

          {view === 'settings' && (
            <><BrowserAlerts confirmation={confirmation} clearConfirmation={()=>{
              setConfirmation(null);
              history.replaceState(null,'',location.pathname+location.search);
            }}/><ConnectGitHub key={activeProject?.id} project={activeProject}/><SettingsView onReset={loadBugsAndClusters} notify={notify} /></>
          )}
        </main>
      </div>

      {showNewProject && (
        <NewProjectModal
          onClose={() => setShowNewProject(false)}
          onCreated={(proj) => {
            setProjects((prev) => [...prev, proj]);
            setActiveProjectId(proj.id);setView('sdk');setSidebarOpen(false);
          }}
          notify={notify}
        />
      )}

      <div className="toast-container">
        {toasts.map((t) => (
          <div key={t.id} className="toast" style={t.type === 'danger' ? { borderColor: 'rgba(244,63,94,0.4)', color: 'var(--danger)' } : undefined}>
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}
