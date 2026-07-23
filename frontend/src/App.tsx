import {
  BookOpen,
  CalendarCheck,
  Check,
  Download,
  FileText,
  Home,
  ListFilter,
  Loader2,
  LogOut,
  Mic,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings,
  Tags,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  createContext,
  FormEvent,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Link,
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { api, audioUrl, downloadExport, setToken } from './api';
import { playAudio } from './audio';
import { filterSentenceWordsForBatch } from './quick-add';
import type {
  ExportFormat,
  PersonalWord,
  PronunciationStatus,
  ReviewResult,
  User,
  UserSettings,
  WordInput,
  WordRelation,
  WordRelationType,
  WordStatus,
} from './types';
import {
  extractSentenceWordCandidates,
  getReviewSpellingPrompt,
  normalizeSpellingAnswer,
} from './word-forms';
import { relationTypeLabels, wordRelationTypes } from './word-relations';

const statusLabels: Record<WordStatus, string> = {
  new: '新词',
  learning: '学习中',
  familiar: '熟悉',
  mastered: '掌握',
};

const statusDescriptions: Record<WordStatus, string> = {
  new: '刚记录，等待第一次复习',
  learning: '还会忘，需要继续复习',
  familiar: '基本认识，但还没长期掌握',
  mastered: '已稳定掌握，复习间隔更长',
};

const pronunciationLabels: Record<PronunciationStatus, string> = {
  unread: '未读',
  not_fluent: '不流利',
  fluent: '流利',
};

const pronunciationDescriptions: Record<PronunciationStatus, string> = {
  unread: '还没有记录朗读情况',
  not_fluent: '读起来不够顺，需要再练',
  fluent: '可以顺畅读出这个词',
};

const relationTypeOptions = wordRelationTypes.map(value => ({
  value,
  label: relationTypeLabels[value],
}));

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  register: (email: string, username: string, password: string) => Promise<{ message: string; devVerifyUrl?: string }>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('Auth context is missing');
  }
  return value;
}

function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api.auth.me()
      .then(({ user: currentUser }) => {
        if (active) setUser(currentUser);
      })
      .catch(() => {
        setToken(null);
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    loading,
    async login(email, password, rememberMe) {
      const result = await api.auth.login(email, password, rememberMe);
      setToken(result.token);
      setUser(result.user);
    },
    async register(email, username, password) {
      const result = await api.auth.register(email, username, password);
      return { message: result.message, devVerifyUrl: result.devVerifyUrl };
    },
    logout() {
      setToken(null);
      setUser(null);
    },
  }), [loading, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function parseTags(value: string): string[] {
  return value
    .split(/[,，]/)
    .map(tag => tag.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function formatDate(seconds: number | null): string {
  if (!seconds) {
    return '未安排';
  }
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(seconds * 1000));
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return <LoadingScreen />;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

function LoadingScreen() {
  return (
    <div className="loading-screen">
      <Loader2 className="spin" size={24} />
    </div>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [pathname]);

  return null;
}

function Shell() {
  const { user, logout } = useAuth();
  const navItems = [
    { to: '/', label: '今日', icon: Home },
    { to: '/quick-add', label: '记录', icon: Plus },
    { to: '/words', label: '词条', icon: BookOpen },
    { to: '/review', label: '复习', icon: CalendarCheck },
    { to: '/settings', label: '设置', icon: Settings },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/" className="brand">
          <span className="brand-mark">LE</span>
          <span>LearnEnglish</span>
        </Link>
        <nav className="nav-list" aria-label="主导航">
          {navItems.map(item => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} className="nav-link">
              <item.icon size={18} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="user-mini">
            <strong>{user?.username}</strong>
            <span>{user?.email}</span>
          </div>
          <button className="icon-button" type="button" onClick={logout} aria-label="退出登录" title="退出登录">
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}

function AuthPage() {
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [devVerifyUrl, setDevVerifyUrl] = useState('');
  const [error, setError] = useState('');

  if (user) {
    return <Navigate to="/" replace />;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    setDevVerifyUrl('');

    try {
      if (mode === 'login') {
        await login(email, password, rememberMe);
        navigate('/');
      } else {
        const result = await register(email, username, password);
        setMessage(result.message);
        setDevVerifyUrl(result.devVerifyUrl || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-panel">
        <div className="auth-brand">
          <span className="brand-mark">LE</span>
          <h1>LearnEnglish</h1>
        </div>
        <div className="segmented">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>登录</button>
          <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>注册</button>
        </div>
        <form className="stack-form" onSubmit={submit}>
          {mode === 'register' && (
            <label>
              <span>用户名</span>
              <input value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" />
            </label>
          )}
          <label>
            <span>邮箱</span>
            <input type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" />
          </label>
          <label>
            <span>密码</span>
            <input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
          </label>
          {mode === 'login' && (
            <label className="check-row">
              <input type="checkbox" checked={rememberMe} onChange={event => setRememberMe(event.target.checked)} />
              <span>保持登录</span>
            </label>
          )}
          {error && <p className="form-error">{error}</p>}
          {message && <p className="form-success">{message}</p>}
          {devVerifyUrl && <a className="dev-link" href={devVerifyUrl}>打开本地验证链接</a>}
          <button className="primary-button" type="submit" disabled={busy}>
            {busy ? <Loader2 className="spin" size={18} /> : <Check size={18} />}
            <span>{mode === 'login' ? '登录' : '注册'}</span>
          </button>
          {mode === 'login' && <Link className="text-link" to="/forgot-password">忘记密码</Link>}
        </form>
      </section>
    </main>
  );
}

function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [devResetUrl, setDevResetUrl] = useState('');
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setMessage('');
    setDevResetUrl('');
    setError('');
    try {
      const result = await api.auth.forgotPassword(email);
      setMessage(result.message);
      setDevResetUrl(result.devResetUrl || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送失败');
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-panel">
        <h1>重置密码</h1>
        <form className="stack-form" onSubmit={submit}>
          <label>
            <span>邮箱</span>
            <input type="email" value={email} onChange={event => setEmail(event.target.value)} />
          </label>
          {error && <p className="form-error">{error}</p>}
          {message && <p className="form-success">{message}</p>}
          {devResetUrl && <a className="dev-link" href={devResetUrl}>打开本地重置链接</a>}
          <button className="primary-button" type="submit"><Check size={18} /><span>发送</span></button>
          <Link className="text-link" to="/login">返回登录</Link>
        </form>
      </section>
    </main>
  );
}

function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      await api.auth.resetPassword(searchParams.get('token') || '', password);
      navigate('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : '重置失败');
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-panel">
        <h1>设置新密码</h1>
        <form className="stack-form" onSubmit={submit}>
          <label>
            <span>新密码</span>
            <input type="password" value={password} onChange={event => setPassword(event.target.value)} />
          </label>
          {error && <p className="form-error">{error}</p>}
          <button className="primary-button" type="submit"><Save size={18} /><span>保存</span></button>
        </form>
      </section>
    </main>
  );
}

function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const [message, setMessage] = useState('验证中');

  useEffect(() => {
    api.auth.verifyEmail(searchParams.get('token') || '')
      .then(result => setMessage(result.message))
      .catch(err => setMessage(err instanceof Error ? err.message : '验证失败'));
  }, [searchParams]);

  return (
    <main className="auth-layout">
      <section className="auth-panel">
        <h1>邮箱验证</h1>
        <p className="muted">{message}</p>
        <Link className="primary-button" to="/login"><Check size={18} /><span>去登录</span></Link>
      </section>
    </main>
  );
}

function TodayPage() {
  const [stats, setStats] = useState({ total: 0, new: 0, learning: 0, familiar: 0, mastered: 0, due: 0, needsCompletion: 0 });
  const [dueWords, setDueWords] = useState<PersonalWord[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [statsResult, dueResult] = await Promise.all([
      api.words.stats(),
      api.words.due(6),
    ]);
    setStats(statsResult.stats);
    setDueWords(dueResult.words);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const metrics = [
    { label: '总词条', value: stats.total },
    { label: '今日复习', value: stats.due },
    { label: '待补全', value: stats.needsCompletion },
    { label: '已掌握', value: stats.mastered },
  ];

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>今日</h1>
          <p>个人语境新词</p>
        </div>
        <Link className="primary-button" to="/quick-add"><Plus size={18} /><span>记录</span></Link>
      </header>

      <section className="metric-grid">
        {metrics.map(metric => (
          <div className="metric" key={metric.label}>
            <span>{metric.label}</span>
            <strong>{loading ? '-' : metric.value}</strong>
          </div>
        ))}
      </section>

      <div className="two-column">
        <QuickAddPanel onCreated={load} />
        <section className="panel">
          <div className="panel-heading">
            <h2>到期复习</h2>
            <Link to="/review" className="text-link">进入复习</Link>
          </div>
          <WordList words={dueWords} emptyText="暂无到期词条" compact />
        </section>
      </div>
    </div>
  );
}

function QuickAddPanel({ onCreated }: { onCreated?: () => void | Promise<void> }) {
  const [word, setWord] = useState('');
  const [sourceSentence, setSourceSentence] = useState('');
  const [meaning, setMeaning] = useState('');
  const [source, setSource] = useState('');
  const [tags, setTags] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [selectedSentenceWords, setSelectedSentenceWords] = useState<string[]>([]);
  const sentenceCandidates = useMemo(() => extractSentenceWordCandidates(sourceSentence), [sourceSentence]);
  const selectedSentenceSet = useMemo(() => new Set(selectedSentenceWords), [selectedSentenceWords]);

  useEffect(() => {
    setSelectedSentenceWords(current => current.filter(item => sentenceCandidates.includes(item)));
  }, [sentenceCandidates]);

  function toggleSentenceWord(candidate: string) {
    setSelectedSentenceWords(current => (
      current.includes(candidate)
        ? current.filter(item => item !== candidate)
        : [...current, candidate]
    ));
  }

  async function save() {
    const selectedWords = filterSentenceWordsForBatch(word, selectedSentenceWords, sentenceCandidates);
    if (!word.trim() && selectedWords.length === 0) {
      setMessage('请填写单词，或从来源句选择要添加的词。');
      return;
    }

    setBusy(true);
    setMessage('');

    try {
      let createdManualWord = false;
      let createdSentenceWords = 0;
      let skippedSentenceWords = 0;

      if (word.trim()) {
        const result = await api.words.quick({
          word,
          meaning,
          sourceSentence,
          source,
          tags: parseTags(tags),
        });
        createdManualWord = true;
      }

      if (selectedWords.length > 0) {
        const result = await api.words.fromSentence({
          sourceSentence,
          words: selectedWords,
          source,
          tags: parseTags(tags),
        });
        createdSentenceWords = result.created.length;
        skippedSentenceWords = result.skipped.length;
      }

      setWord('');
      setMeaning('');
      setSourceSentence('');
      setSource('');
      setTags('');
      setSelectedSentenceWords([]);
      const messages: string[] = [];
      if (createdManualWord) {
        messages.push('已保存单词');
      }
      if (selectedWords.length > 0) {
        messages.push(`来源句加入 ${createdSentenceWords} 个词条，跳过 ${skippedSentenceWords} 个`);
      }
      setMessage(messages.join('；') || '已保存');
      await onCreated?.();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    await save();
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>快速记录</h2>
      </div>
      <form className="stack-form" onSubmit={submit}>
        <label>
          <span>单词</span>
          <input value={word} onChange={event => setWord(event.target.value)} />
        </label>
        <label>
          <span>来源句</span>
          <small className="field-help">包含这个词的原句，复习时会用于听句子和填空回忆。</small>
          <textarea value={sourceSentence} onChange={event => setSourceSentence(event.target.value)} rows={3} />
        </label>
        {sentenceCandidates.length > 0 && (
          <div className="sentence-word-picker">
            <div className="sentence-word-picker-heading">
              <div>
                <span>从来源句添加</span>
                <small>选择一个或多个词，保存后会分别创建独立词条。</small>
              </div>
              <div className="sentence-word-picker-actions">
                <button type="button" className="secondary-button" onClick={() => setSelectedSentenceWords(sentenceCandidates)} disabled={busy || selectedSentenceWords.length === sentenceCandidates.length}>全选</button>
                <button type="button" className="secondary-button" onClick={() => setSelectedSentenceWords([])} disabled={busy || selectedSentenceWords.length === 0}>清空</button>
              </div>
            </div>
            <div className="sentence-word-list">
              {sentenceCandidates.map(candidate => {
                const selected = selectedSentenceSet.has(candidate);
                return (
                  <button
                    key={candidate}
                    type="button"
                    className={`sentence-word-chip${selected ? ' selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => toggleSentenceWord(candidate)}
                    disabled={busy}
                  >
                    {selected && <Check size={14} />}
                    <span>{candidate}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <label>
          <span>释义</span>
          <input value={meaning} onChange={event => setMeaning(event.target.value)} />
        </label>
        <div className="form-grid">
          <label>
            <span>来源（可选）</span>
            <small className="field-help">记录出处，比如网页、书名、视频、课程或项目名。</small>
            <input value={source} onChange={event => setSource(event.target.value)} />
          </label>
          <label>
            <span>标签（可选）</span>
            <small className="field-help">用于分组和筛选，多个标签用逗号分隔。</small>
            <input value={tags} onChange={event => setTags(event.target.value)} />
          </label>
        </div>
        {message && <p className={message.includes('失败') || message.includes('required') || message.includes('请') ? 'form-error' : 'form-success'}>{message}</p>}
        <div className="form-actions">
          <button className="secondary-button" type="submit" disabled={busy}>
            {busy ? <Loader2 className="spin" size={18} /> : <Save size={18} />}
            <span>保存</span>
          </button>
        </div>
      </form>
    </section>
  );
}

function QuickAddPage() {
  return (
    <div className="page narrow">
      <header className="page-header">
        <div>
          <h1>记录</h1>
          <p>捕捉语境新词</p>
        </div>
      </header>
      <QuickAddPanel />
    </div>
  );
}

function WordsPage() {
  const [words, setWords] = useState<PersonalWord[]>([]);
  const [tags, setTags] = useState<{ id: string; name: string; wordCount?: number }[]>([]);
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState<WordStatus | 'all'>('all');
  const [tag, setTag] = useState('');
  const [needsCompletion, setNeedsCompletion] = useState(false);
  const [sort, setSort] = useState('created_desc');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await api.words.list({
      keyword,
      status,
      tag,
      needsCompletion,
      sort,
      pageSize: 100,
    });
    setWords(result.words);
    setLoading(false);
  }, [keyword, needsCompletion, sort, status, tag]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    api.tags.list().then(result => setTags(result.tags)).catch(() => setTags([]));
  }, []);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>词条</h1>
          <p>{loading ? '加载中' : `${words.length} 个结果`}</p>
        </div>
        <Link className="primary-button" to="/quick-add"><Plus size={18} /><span>记录</span></Link>
      </header>

      <section className="toolbar">
        <label className="search-box">
          <Search size={18} />
          <input value={keyword} onChange={event => setKeyword(event.target.value)} placeholder="搜索" />
        </label>
        <label>
          <ListFilter size={16} />
          <select value={status} onChange={event => setStatus(event.target.value as WordStatus | 'all')}>
            <option value="all">全部学习状态</option>
            {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>
          <Tags size={16} />
          <select value={tag} onChange={event => setTag(event.target.value)}>
            <option value="">全部标签</option>
            {tags.map(item => <option key={item.id} value={item.name}>{item.name}</option>)}
          </select>
        </label>
        <label>
          <ListFilter size={16} />
          <select value={sort} onChange={event => setSort(event.target.value)}>
            <option value="created_desc">最新</option>
            <option value="created_asc">最早</option>
            <option value="word">字母</option>
            <option value="due">复习时间</option>
          </select>
        </label>
        <label className="check-row tight">
          <input type="checkbox" checked={needsCompletion} onChange={event => setNeedsCompletion(event.target.checked)} />
          <span>待补全</span>
        </label>
      </section>

      <WordList words={words} emptyText="暂无词条" />
    </div>
  );
}

function WordList({ words, emptyText, compact = false }: { words: PersonalWord[]; emptyText: string; compact?: boolean }) {
  if (words.length === 0) {
    return <div className="empty-state">{emptyText}</div>;
  }

  return (
    <div className={compact ? 'word-list compact' : 'word-list'}>
      {words.map(word => (
        <Link className="word-row" to={`/words/${word.id}`} key={word.id}>
          <div>
            <div className="word-title">
              <strong>{word.word}</strong>
              <span className={`status-badge status-${word.status}`}>{statusLabels[word.status]}</span>
            </div>
            <p>{word.meaning || word.sourceSentence || '待补全'}</p>
            {word.tags.length > 0 && (
              <div className="tag-row">
                {word.tags.map(tag => <span key={tag.id}>{tag.name}</span>)}
              </div>
            )}
          </div>
          <span className="date-pill">{formatDate(word.nextReviewAt)}</span>
        </Link>
      ))}
    </div>
  );
}

function RelatedWordsPanel({ word }: { word: PersonalWord }) {
  const [relations, setRelations] = useState<WordRelation[]>([]);
  const [targetWordText, setTargetWordText] = useState('');
  const [targetWordId, setTargetWordId] = useState('');
  const [suggestions, setSuggestions] = useState<PersonalWord[]>([]);
  const [relationType, setRelationType] = useState<WordRelationType>('family');
  const [note, setNote] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editRelationType, setEditRelationType] = useState<WordRelationType>('family');
  const [editNote, setEditNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const relatedWordIds = useMemo(() => new Set(relations.map(relation => relation.relatedWord.id)), [relations]);

  const loadRelations = useCallback(async () => {
    const result = await api.words.relations(word.id);
    setRelations(result.relations);
  }, [word.id]);

  useEffect(() => {
    void loadRelations();
  }, [loadRelations]);

  useEffect(() => {
    const keyword = targetWordText.trim();
    if (!keyword) {
      setSuggestions([]);
      return;
    }

    let active = true;
    api.words.list({ keyword, pageSize: 6, sort: 'word' })
      .then(result => {
        if (!active) return;
        setSuggestions(result.words.filter(item => item.id !== word.id && !relatedWordIds.has(item.id)).slice(0, 5));
      })
      .catch(() => {
        if (active) setSuggestions([]);
      });

    return () => {
      active = false;
    };
  }, [relatedWordIds, targetWordText, word.id]);

  async function addRelation(event: FormEvent) {
    event.preventDefault();
    const targetWord = targetWordText.trim();
    if (!targetWordId && !targetWord) {
      setMessage('请输入或选择相关词。');
      return;
    }

    setBusy(true);
    setMessage('');
    try {
      await api.words.addRelation(word.id, {
        targetWordId: targetWordId || undefined,
        targetWord: targetWordId ? undefined : targetWord,
        relationType,
        note,
      });
      setTargetWordText('');
      setTargetWordId('');
      setRelationType('family');
      setNote('');
      await loadRelations();
      setMessage('已添加相关词');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '添加失败');
    } finally {
      setBusy(false);
    }
  }

  function startEdit(relation: WordRelation) {
    setEditingId(relation.id);
    setEditRelationType(relation.relationType);
    setEditNote(relation.note);
    setMessage('');
  }

  async function saveEdit(relationId: string) {
    setBusy(true);
    setMessage('');
    try {
      await api.words.updateRelation(word.id, relationId, {
        relationType: editRelationType,
        note: editNote,
      });
      setEditingId('');
      await loadRelations();
      setMessage('已更新相关词');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '更新失败');
    } finally {
      setBusy(false);
    }
  }

  async function removeRelation(relationId: string) {
    if (!window.confirm('删除这个相关词关联？')) {
      return;
    }

    setBusy(true);
    setMessage('');
    try {
      await api.words.removeRelation(word.id, relationId);
      await loadRelations();
      setMessage('已删除相关词');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel related-words-panel">
      <div className="panel-heading">
        <h2>相关词</h2>
      </div>

      <form className="stack-form" onSubmit={addRelation}>
        <label>
          <span>相关词</span>
          <small className="field-help">选择已有词条，或输入新词直接创建并关联。</small>
          <input
            value={targetWordText}
            onChange={event => {
              setTargetWordText(event.target.value);
              setTargetWordId('');
            }}
            placeholder="例如 correctly"
          />
        </label>
        {suggestions.length > 0 && (
          <div className="relation-suggestions">
            {suggestions.map(item => (
              <button
                key={item.id}
                type="button"
                className={targetWordId === item.id ? 'selected' : ''}
                onClick={() => {
                  setTargetWordText(item.word);
                  setTargetWordId(item.id);
                }}
              >
                <strong>{item.word}</strong>
                <span>{item.meaning || '待补全释义'}</span>
              </button>
            ))}
          </div>
        )}
        <div className="form-grid">
          <label>
            <span>关系类型</span>
            <select value={relationType} onChange={event => setRelationType(event.target.value as WordRelationType)}>
              {relationTypeOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label>
            <span>备注</span>
            <input value={note} onChange={event => setNote(event.target.value)} placeholder="例如：correctly 是副词形式" />
          </label>
        </div>
        <button className="primary-button" type="submit" disabled={busy || (!targetWordId && !targetWordText.trim())}>
          {busy ? <Loader2 className="spin" size={18} /> : <Plus size={18} />}
          <span>添加相关词</span>
        </button>
      </form>

      <div className="related-word-list">
        {relations.length === 0 ? (
          <div className="empty-state compact">暂无相关词</div>
        ) : relations.map(relation => (
          <div className="related-word-item" key={relation.id}>
            <div>
              <Link className="related-word-title" to={`/words/${relation.relatedWord.id}`}>
                <strong>{relation.relatedWord.word}</strong>
                <span>{relation.relationTypeLabel}</span>
              </Link>
              <p>{relation.relatedWord.meaning || '待补全释义'}</p>
              {relation.note && <small>{relation.note}</small>}
            </div>
            {editingId === relation.id ? (
              <div className="related-word-edit">
                <select value={editRelationType} onChange={event => setEditRelationType(event.target.value as WordRelationType)}>
                  {relationTypeOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
                <input value={editNote} onChange={event => setEditNote(event.target.value)} />
                <button className="primary-button" type="button" disabled={busy} onClick={() => saveEdit(relation.id)}>保存</button>
                <button className="secondary-button" type="button" disabled={busy} onClick={() => setEditingId('')}>取消</button>
              </div>
            ) : (
              <div className="related-word-actions">
                <button className="secondary-button" type="button" disabled={busy} onClick={() => startEdit(relation)}>编辑</button>
                <button className="danger-button" type="button" disabled={busy} onClick={() => removeRelation(relation.id)}>删除</button>
              </div>
            )}
          </div>
        ))}
      </div>
      {message && <p className={message.includes('失败') || message.includes('required') || message.includes('请输入') ? 'form-error' : 'form-success'}>{message}</p>}
    </section>
  );
}

function WordDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [word, setWord] = useState<PersonalWord | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [form, setForm] = useState<WordInput & { tagsText: string }>({ word: '', tagsText: '' });
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    setBusy(true);
    const [wordResult, settingsResult] = await Promise.all([
      api.words.get(id),
      api.settings.get(),
    ]);
    setWord(wordResult.word);
    setSettings(settingsResult.settings);
    setForm({
      word: wordResult.word.word,
      phonetic: wordResult.word.phonetic,
      meaning: wordResult.word.meaning,
      sourceSentence: wordResult.word.sourceSentence,
      mySentence: wordResult.word.mySentence,
      source: wordResult.word.source,
      status: wordResult.word.status,
      pronunciationStatus: wordResult.word.pronunciationStatus,
      nextReviewAt: wordResult.word.nextReviewAt,
      tagsText: wordResult.word.tags.map(tag => tag.name).join(', '),
    });
    setBusy(false);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  function updateField<K extends keyof typeof form>(key: K, value: typeof form[K]) {
    setForm(current => ({ ...current, [key]: value }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!id) return;
    setMessage('');
    const result = await api.words.update(id, {
      ...form,
      tags: parseTags(form.tagsText),
    });
    setWord(result.word);
    setMessage('已保存');
  }

  async function remove() {
    if (!id || !window.confirm('删除这个词条？')) return;
    await api.words.remove(id);
    navigate('/words');
  }

  async function setPronunciation(value: PronunciationStatus) {
    if (!id) return;
    const result = await api.words.pronunciation(id, value);
    setWord(result.word);
    updateField('pronunciationStatus', value);
  }

  if (busy || !word) {
    return <LoadingScreen />;
  }

  return (
    <div className="page narrow">
      <header className="page-header">
        <div>
          <h1>{word.word}</h1>
          <div className="status-summary" aria-label="词条状态">
            <span>
              <strong>学习状态：{statusLabels[word.status]}</strong>
              <small>{statusDescriptions[word.status]}</small>
            </span>
            <span>
              <strong>发音状态：{pronunciationLabels[word.pronunciationStatus]}</strong>
              <small>{pronunciationDescriptions[word.pronunciationStatus]}</small>
            </span>
          </div>
        </div>
        <button className="danger-button" type="button" onClick={remove}><Trash2 size={18} /><span>删除</span></button>
      </header>

      <section className="action-group">
        <div className="action-group-title">
          <strong>播放</strong>
          <span>听单词或来源句的发音。</span>
        </div>
        <div className="action-strip">
          <button type="button" onClick={() => playAudio(audioUrl('word', word.word, settings?.ttsVoice))}><Volume2 size={18} /><span>播放单词</span></button>
          {word.sourceSentence && <button type="button" onClick={() => playAudio(audioUrl('sentence', word.sourceSentence, settings?.ttsVoice))}><Volume2 size={18} /><span>播放来源句</span></button>}
        </div>
      </section>

      <section className="action-group">
        <div className="action-group-title">
          <strong>发音状态</strong>
          <span>只记录你能否顺畅读出，不影响学习状态。</span>
        </div>
        <div className="action-strip">
          <button type="button" onClick={() => setPronunciation('not_fluent')} title="标记为发音不流利"><Mic size={18} /><span>标记发音不流利</span></button>
          <button type="button" onClick={() => setPronunciation('fluent')} title="标记为发音流利"><Check size={18} /><span>标记发音流利</span></button>
        </div>
      </section>

      <RelatedWordsPanel word={word} />

      <form className="panel stack-form" onSubmit={save}>
        <div className="form-grid">
          <label>
            <span>单词</span>
            <input value={form.word} onChange={event => updateField('word', event.target.value)} />
          </label>
          <label>
            <span>音标</span>
            <input value={form.phonetic || ''} onChange={event => updateField('phonetic', event.target.value)} />
          </label>
        </div>
        <label>
          <span>释义</span>
          <textarea rows={3} value={form.meaning || ''} onChange={event => updateField('meaning', event.target.value)} />
        </label>
        <label>
          <span>来源句</span>
          <small className="field-help">包含这个词的原句，复习时会用于听句子和填空回忆。</small>
          <textarea rows={4} value={form.sourceSentence || ''} onChange={event => updateField('sourceSentence', event.target.value)} />
        </label>
        <label>
          <span>我的句子</span>
          <textarea rows={3} value={form.mySentence || ''} onChange={event => updateField('mySentence', event.target.value)} />
        </label>
        <div className="form-grid">
          <label>
            <span>来源（可选）</span>
            <small className="field-help">记录出处，比如网页、书名、视频、课程或项目名。</small>
            <input value={form.source || ''} onChange={event => updateField('source', event.target.value)} />
          </label>
          <label>
            <span>标签（可选）</span>
            <small className="field-help">用于分组和筛选，多个标签用逗号分隔。</small>
            <input value={form.tagsText} onChange={event => updateField('tagsText', event.target.value)} />
          </label>
          <label>
            <span>学习状态</span>
            <small className="field-help">控制复习进度，不等同于发音是否流利。</small>
            <select value={form.status} onChange={event => updateField('status', event.target.value as WordStatus)}>
              {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        {message && <p className="form-success">{message}</p>}
        <button className="primary-button" type="submit"><Save size={18} /><span>保存</span></button>
      </form>
    </div>
  );
}

function ReviewPage() {
  const [words, setWords] = useState<PersonalWord[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const [spellingInput, setSpellingInput] = useState('');
  const [spellingMessage, setSpellingMessage] = useState('');
  const [spellingState, setSpellingState] = useState<'success' | 'error' | ''>('');
  const [answerRelations, setAnswerRelations] = useState<WordRelation[]>([]);
  const [loading, setLoading] = useState(true);

  const current = words[0];
  const spellingPrompt = useMemo(
    () => current ? getReviewSpellingPrompt(current.sourceSentence, current.word) : null,
    [current?.id, current?.sourceSentence, current?.word]
  );

  const load = useCallback(async () => {
    setLoading(true);
    const [dueResult, settingsResult] = await Promise.all([
      api.words.due(50),
      api.settings.get(),
    ]);
    setWords(dueResult.words);
    setSettings(settingsResult.settings);
    setShowAnswer(false);
    setSpellingInput('');
    setSpellingMessage('');
    setSpellingState('');
    setAnswerRelations([]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!showAnswer || !current) {
      setAnswerRelations([]);
      return;
    }

    let active = true;
    api.words.relations(current.id)
      .then(result => {
        if (active) setAnswerRelations(result.relations);
      })
      .catch(() => {
        if (active) setAnswerRelations([]);
      });

    return () => {
      active = false;
    };
  }, [current?.id, showAnswer]);

  async function review(result: ReviewResult) {
    if (!current) return;
    await api.words.review(current.id, result);
    setWords(items => items.slice(1));
    setShowAnswer(false);
    setSpellingInput('');
    setSpellingMessage('');
    setSpellingState('');
    setAnswerRelations([]);
  }

  function verifySpelling(event: FormEvent) {
    event.preventDefault();
    if (!current || !spellingPrompt?.answer) return;

    const expected = normalizeSpellingAnswer(spellingPrompt.answer);
    const actual = normalizeSpellingAnswer(spellingInput);
    if (!actual) {
      setSpellingMessage(spellingPrompt.mode === 'cloze' ? '请输入被遮住的单词。' : '请输入听到的单词。');
      setSpellingState('error');
      return;
    }

    if (actual === expected) {
      setSpellingMessage('正确');
      setSpellingState('success');
    } else {
      setSpellingMessage('不正确，再试一次。');
      setSpellingState('error');
    }
  }

  if (loading) {
    return <LoadingScreen />;
  }

  return (
    <div className="page review-page">
      <header className="page-header">
        <div>
          <h1>复习</h1>
          <p>{words.length} 个到期词条</p>
        </div>
        <button className="secondary-button" type="button" onClick={load}><RotateCcw size={18} /><span>刷新</span></button>
      </header>

      {!current ? (
        <div className="empty-state large">暂无到期词条</div>
      ) : (
        <section className="review-card">
          <div className="review-word">
            <span>{statusLabels[current.status]}</span>
            <h2>{showAnswer ? spellingPrompt?.answer || current.word : spellingPrompt?.prompt}</h2>
          </div>
          {showAnswer && (
            <div className="answer-block">
              <strong>{spellingPrompt?.answer || current.word}</strong>
              {spellingPrompt?.mode === 'cloze' && spellingPrompt.answer !== normalizeSpellingAnswer(current.word) && <span>词条：{current.word}</span>}
              {current.phonetic && <span>{current.phonetic}</span>}
              <p>{current.meaning || '待补全释义'}</p>
              {current.sourceSentence && <blockquote>{current.sourceSentence}</blockquote>}
              {answerRelations.length > 0 && (
                <div className="answer-relations">
                  <span>相关词</span>
                  {answerRelations.map(relation => (
                    <Link key={relation.id} to={`/words/${relation.relatedWord.id}`}>
                      <strong>{relation.relatedWord.word}</strong>
                      <small>{relation.relationTypeLabel}</small>
                      {relation.note && <em>{relation.note}</em>}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
          <form className="spelling-check" onSubmit={verifySpelling}>
            <label htmlFor="review-spelling">{spellingPrompt?.mode === 'cloze' ? '拼写验证' : '单词听写'}</label>
            {spellingPrompt?.hint && <p className="spelling-hint">{spellingPrompt.hint}</p>}
            <div className="spelling-row">
              <input
                id="review-spelling"
                value={spellingInput}
                onChange={event => {
                  setSpellingInput(event.target.value);
                  setSpellingMessage('');
                  setSpellingState('');
                }}
                placeholder={spellingPrompt?.placeholder || '输入单词'}
              />
              <button className="secondary-button" type="submit">验证</button>
            </div>
            {spellingMessage && <p className={spellingState === 'success' ? 'form-success' : 'form-error'}>{spellingMessage}</p>}
          </form>
          <div className="action-strip center">
            <button type="button" onClick={() => playAudio(audioUrl('word', current.word, settings?.ttsVoice))}><Volume2 size={18} /><span>单词</span></button>
            {current.sourceSentence && <button type="button" onClick={() => playAudio(audioUrl('sentence', current.sourceSentence, settings?.ttsVoice))}><Volume2 size={18} /><span>句子</span></button>}
            <button type="button" onClick={() => setShowAnswer(value => !value)}>{showAnswer ? <X size={18} /> : <FileText size={18} />}<span>{showAnswer ? '隐藏' : '答案'}</span></button>
          </div>
          <div className="review-actions">
            <button type="button" className="danger-button" onClick={() => review('forgot')}>忘记</button>
            <button type="button" className="secondary-button" onClick={() => review('vague')}>模糊</button>
            <button type="button" className="success-button" onClick={() => review('known')}>认识</button>
          </div>
        </section>
      )}
    </div>
  );
}

function SettingsPage() {
  const [form, setForm] = useState<UserSettings | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.settings.get().then(result => setForm(result.settings));
  }, []);

  function setNumber(key: keyof UserSettings, value: string) {
    if (!form) return;
    setForm({ ...form, [key]: Number(value) });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!form) return;
    setBusy(true);
    setMessage('');
    const result = await api.settings.update(form);
    setForm(result.settings);
    setMessage('已保存');
    setBusy(false);
  }

  async function exportFile(format: ExportFormat) {
    setMessage('');
    try {
      await downloadExport(format);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '导出失败');
    }
  }

  if (!form) {
    return <LoadingScreen />;
  }

  return (
    <div className="page narrow">
      <header className="page-header">
        <div>
          <h1>设置</h1>
          <p>语音与复习间隔</p>
        </div>
      </header>

      <form className="panel stack-form" onSubmit={submit}>
        <label>
          <span>Azure TTS voice</span>
          <input value={form.ttsVoice} onChange={event => setForm({ ...form, ttsVoice: event.target.value })} />
        </label>
        <div className="form-grid four">
          <label>
            <span>忘记</span>
            <input type="number" min={1} max={365} value={form.reviewIntervalForgot} onChange={event => setNumber('reviewIntervalForgot', event.target.value)} />
          </label>
          <label>
            <span>模糊</span>
            <input type="number" min={1} max={365} value={form.reviewIntervalVague} onChange={event => setNumber('reviewIntervalVague', event.target.value)} />
          </label>
          <label>
            <span>认识</span>
            <input type="number" min={1} max={365} value={form.reviewIntervalKnown} onChange={event => setNumber('reviewIntervalKnown', event.target.value)} />
          </label>
          <label>
            <span>掌握</span>
            <input type="number" min={1} max={365} value={form.reviewIntervalMastered} onChange={event => setNumber('reviewIntervalMastered', event.target.value)} />
          </label>
        </div>
        {message && <p className={message === '已保存' ? 'form-success' : 'form-error'}>{message}</p>}
        <button className="primary-button" type="submit" disabled={busy}>
          {busy ? <Loader2 className="spin" size={18} /> : <Save size={18} />}
          <span>保存</span>
        </button>
      </form>

      <section className="panel">
        <div className="panel-heading">
          <h2>导出</h2>
        </div>
        <div className="action-strip">
          <button type="button" onClick={() => exportFile('markdown')}><Download size={18} /><span>Markdown</span></button>
          <button type="button" onClick={() => exportFile('csv')}><Download size={18} /><span>CSV</span></button>
          <button type="button" onClick={() => exportFile('json')}><Download size={18} /><span>JSON</span></button>
        </div>
      </section>
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <ScrollToTop />
      <Routes>
        <Route path="/login" element={<AuthPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/" element={<RequireAuth><Shell /></RequireAuth>}>
          <Route index element={<TodayPage />} />
          <Route path="quick-add" element={<QuickAddPage />} />
          <Route path="words" element={<WordsPage />} />
          <Route path="words/:id" element={<WordDetailPage />} />
          <Route path="review" element={<ReviewPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
