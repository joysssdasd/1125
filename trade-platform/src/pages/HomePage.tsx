import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUser } from '../contexts/UserContext'
import { supabase } from '../lib/supabase'
import {
  Home,
  PlusCircle,
  User,
  Search,
  LogOut,
  RefreshCw,
  Loader2,
  Filter
} from 'lucide-react'
import { SearchPanel } from '../components/SearchPanel'
import { useDebounce } from '../hooks/use-debounce'
import { usePostsFeed } from '../hooks/use-posts-feed'

const PAGE_SIZE = 30
const MAX_HISTORY = 10
const LOCAL_HISTORY_KEY = 'trade_platform_search_history'

const tradeTypeMap: Record<number, { label: string; color: string }> = {
  1: { label: '求购', color: 'bg-green-100 text-green-700' },
  2: { label: '出售', color: 'bg-blue-100 text-blue-700' },
  3: { label: '做多', color: 'bg-red-100 text-red-700' },
  4: { label: '做空', color: 'bg-purple-100 text-purple-700' }
}

const typeFilters = [
  { value: null, label: '全部' },
  { value: 1, label: '求购' },
  { value: 2, label: '出售' },
  { value: 3, label: '做多' },
  { value: 4, label: '做空' }
] as const

interface TradeStats {
  total: number
  today: number
}

export default function HomePage() {
  const [searchKeyword, setSearchKeyword] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [selectedType, setSelectedType] = useState<number | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [pullDistance, setPullDistance] = useState(0)
  const [stats, setStats] = useState<TradeStats>({ total: 0, today: 0 })
  const [searchHistory, setSearchHistory] = useState<string[]>([])
  const [showSearchPanel, setShowSearchPanel] = useState(false)
  const debouncedKeyword = useDebounce(searchKeyword, 400)
  const { user, setUser, logout } = useUser()
  const navigate = useNavigate()
  const touchStartY = useRef(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const loadMoreRef = useRef<HTMLDivElement | null>(null)
  const hidePanelTimer = useRef<number>()
  const lastHistoryRef = useRef({ keyword: '', timestamp: 0 })

  const {
    posts,
    loading,
    isLoadingMore,
    hasMore,
    fetchInitial,
    fetchMore
  } = usePostsFeed({
    query: activeQuery,
    tradeType: selectedType,
    pageSize: PAGE_SIZE
  })

  useEffect(() => {
    fetchInitial()
  }, [fetchInitial])

  const loadStats = async () => {
    try {
      const todayStart = new Date()
      todayStart.setHours(0, 0, 0, 0)
      const [{ count: totalCount }, { count: todayCount }] = await Promise.all([
        supabase
          .from('posts')
          .select('id', { count: 'exact', head: true })
          .eq('status', 1),
        supabase
          .from('posts')
          .select('id', { count: 'exact', head: true })
          .eq('status', 1)
          .gte('created_at', todayStart.toISOString())
      ])
      setStats({
        total: totalCount || 0,
        today: todayCount || 0
      })
    } catch (error) {
      console.error('统计数据加载失败:', error)
    }
  }

  useEffect(() => {
    loadStats()
  }, [])

  useEffect(() => {
    if (debouncedKeyword.trim().length >= 2) {
      setActiveQuery(debouncedKeyword.trim())
      upsertSearchHistory(debouncedKeyword)
    } else if (!debouncedKeyword.trim()) {
      setActiveQuery('')
    }
  }, [debouncedKeyword])

  const persistLocalHistory = (values: string[]) => {
    try {
      localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(values))
    } catch {
      // ignore storage errors
    }
  }

  const loadHistoryFromStorage = () => {
    try {
      const stored = localStorage.getItem(LOCAL_HISTORY_KEY)
      if (stored) {
        setSearchHistory(JSON.parse(stored))
      }
    } catch {
      setSearchHistory([])
    }
  }

  useEffect(() => {
    loadHistoryFromStorage()
  }, [])

  const mergeHistory = (keywords: string[]) => {
    setSearchHistory((prev) => {
      const merged = [...keywords, ...prev].reduce<string[]>((acc, keyword) => {
        if (keyword && !acc.includes(keyword)) {
          acc.push(keyword)
        }
        return acc
      }, [])
      const limited = merged.slice(0, MAX_HISTORY)
      persistLocalHistory(limited)
      return limited
    })
  }

  const upsertSearchHistory = async (keyword: string) => {
    const trimmed = keyword.trim()
    if (!trimmed) return

    const now = Date.now()
    if (
      lastHistoryRef.current.keyword === trimmed &&
      now - lastHistoryRef.current.timestamp < 1000
    ) {
      return
    }
    lastHistoryRef.current = { keyword: trimmed, timestamp: now }

    mergeHistory([trimmed])
    if (!user) return
    try {
      await supabase.from('search_history').upsert({
        user_id: user.id,
        keyword: trimmed
      })
    } catch (error) {
      console.error('写入搜索历史失败:', error)
    }
  }

  const clearHistory = async () => {
    setSearchHistory([])
    persistLocalHistory([])
    if (!user) return
    try {
      await supabase.from('search_history').delete().eq('user_id', user.id)
    } catch (error) {
      console.error('清空搜索历史失败:', error)
    }
  }

  const refreshFeed = async () => {
    setRefreshing(true)
    try {
      await Promise.all([fetchInitial(), loadStats()])
    } finally {
      setRefreshing(false)
    }
  }

  const handleQuickTrade = async (post: any, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!user) {
      alert('请先登录')
      return
    }
    if (user.points < 1) {
      alert('积分不足，请先充值')
      navigate('/profile')
      return
    }
    try {
      const { data, error } = await supabase.functions.invoke('view-contact', {
        body: {
          user_id: user.id,
          post_id: post.id
        }
      })

      if (error) throw error

      if (data?.data?.wechat_id) {
        navigator.clipboard.writeText(data.data.wechat_id)
        alert(`交易方式已复制到剪贴板：${data.data.wechat_id}`)

        if (!data.data.already_viewed && user) {
          const { data: updatedUser } = await supabase
            .from('users')
            .select('*')
            .eq('id', user.id)
            .single()
          if (updatedUser) setUser(updatedUser)
        }
      }
    } catch (error: any) {
      alert(error.message || '查看失败')
    }
  }

  const handleSearchSubmit = (value?: string) => {
    const keyword = value ?? searchKeyword
    setSearchKeyword(keyword)
    setActiveQuery(keyword.trim())
    upsertSearchHistory(keyword)
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartY.current = e.touches[0].clientY
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    const currentY = e.touches[0].clientY
    const distance = currentY - touchStartY.current
    if (distance > 0 && containerRef.current?.scrollTop === 0) {
      setPullDistance(Math.min(distance, 120))
    }
  }

  const handleTouchEnd = () => {
    if (pullDistance > 60) {
      refreshFeed()
    }
    setPullDistance(0)
  }

  useEffect(() => {
    if (!hasMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && !loading && !isLoadingMore) {
            fetchMore()
          }
        })
      },
      { rootMargin: '160px' }
    )
    const node = loadMoreRef.current
    if (node) observer.observe(node)
    return () => observer.disconnect()
  }, [fetchMore, hasMore, loading, isLoadingMore])

  const trendingKeywords = useMemo(() => {
    const counts = new Map<string, number>()
    posts.forEach((post) => {
      post.keywords
        ?.split(',')
        .map((kw: string) => kw.trim())
        .filter(Boolean)
        .forEach((keyword: string) => {
          counts.set(keyword, (counts.get(keyword) || 0) + 1)
        })
    })
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([keyword]) => keyword)
  }, [posts])

  return (
    <div
      ref={containerRef}
      className="min-h-screen bg-gray-50 overflow-y-auto"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {pullDistance > 0 && (
        <div
          className="flex items-center justify-center bg-blue-50 transition-all"
          style={{ height: `${pullDistance}px` }}
        >
          <RefreshCw className={`h-5 w-5 text-blue-600 ${refreshing ? 'animate-spin' : ''}`} />
          <span className="ml-2 text-sm text-blue-600">
            {refreshing ? '刷新中...' : pullDistance > 60 ? '松开刷新' : '下拉刷新'}
          </span>
        </div>
      )}

      <div className="sticky top-0 z-20 border-b bg-white/95 backdrop-blur">
        <div className="mx-auto flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between max-w-7xl">
          <div>
            <p className="text-xs uppercase tracking-wide text-gray-500">牛牛交易广场</p>
            <h1 className="text-xl font-bold text-gray-900">快速匹配 · 实时交易</h1>
          </div>
          <div className="flex items-center gap-4 text-sm text-gray-600">
            <div className="text-right">
              <p className="text-xs text-gray-500">可用积分</p>
              <p className="text-lg font-semibold text-blue-600">{user?.points ?? 0}</p>
            </div>
            {user?.is_admin && (
              <button
                onClick={() => navigate('/admin')}
                className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-3 py-1 text-xs font-semibold text-purple-700 transition hover:bg-purple-200"
              >
                <Filter className="h-3.5 w-3.5" />
                管理后台
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="bg-gradient-to-br from-blue-600 to-indigo-600 py-6 text-white">
        <div className="mx-auto max-w-7xl px-4">
          <div className="space-y-4">
            <div className="rounded-2xl bg-white/10 p-4 shadow-lg shadow-blue-500/20 backdrop-blur">
              <div className="flex flex-col gap-2 md:flex-row md:items-center">
                <div className="flex flex-1 items-center gap-3 rounded-full bg-white/90 px-4 py-2 text-gray-900">
                  <Search className="h-5 w-5 text-gray-400" />
                  <input
                    type="text"
                    value={searchKeyword}
                    onChange={(e) => setSearchKeyword(e.target.value)}
                    placeholder="输入关键词、城市、价位或座位等信息"
                    className="flex-1 border-none bg-transparent text-sm placeholder-gray-400 focus:ring-0"
                    onFocus={() => {
                      if (hidePanelTimer.current) window.clearTimeout(hidePanelTimer.current)
                      setShowSearchPanel(true)
                    }}
                    onBlur={() => {
                      hidePanelTimer.current = window.setTimeout(() => setShowSearchPanel(false), 150)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSearchSubmit()
                    }}
                  />
                  {searchKeyword && (
                    <button
                      className="text-xs text-gray-400 transition hover:text-gray-600"
                      onClick={() => {
                        setSearchKeyword('')
                        setActiveQuery('')
                      }}
                    >
                      清除
                    </button>
                  )}
                </div>
                <button
                  onClick={() => handleSearchSubmit()}
                  className="inline-flex items-center justify-center rounded-full bg-blue-600 px-6 py-2 font-medium text-white shadow hover:bg-blue-700"
                >
                  搜索
                </button>
              </div>
              <SearchPanel
                history={searchHistory}
                trending={trendingKeywords}
                onSelect={(value) => {
                  setSearchKeyword(value)
                  handleSearchSubmit(value)
                  setShowSearchPanel(false)
                }}
                onClearHistory={clearHistory}
                visible={showSearchPanel}
              />
            </div>

            <div className="grid gap-3 rounded-2xl bg-white/10 p-3 text-sm text-white md:grid-cols-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-white/60">在架交易</p>
                <p className="text-2xl font-semibold">{stats.total}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-white/60">今日新增</p>
                <p className="text-2xl font-semibold">{stats.today}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-white/60">提示</p>
                <p className="text-sm text-white/90">支持模糊搜索与历史记录，长按关键词可复制</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="border-b bg-white">
        <div className="mx-auto flex flex-wrap gap-2 px-4 py-3 max-w-7xl">
          {typeFilters.map((filter) => (
            <button
              key={filter.label}
              onClick={() => setSelectedType(filter.value)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
                selectedType === filter.value
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 py-3">
        {loading ? (
          <div className="flex items-center justify-center py-12 text-blue-600">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
        ) : posts.length === 0 ? (
          <div className="py-12 text-center text-gray-500">暂无交易信息</div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {posts.map((post) => (
              <div
                key={post.id}
                onClick={() => navigate(`/post/${post.id}`)}
                className="relative cursor-pointer rounded-lg bg-white p-3 shadow-sm transition hover:shadow-md"
              >
                <div className="mb-1.5 flex items-start justify-between">
                  <h3 className="flex-1 truncate pr-2 text-base font-semibold text-gray-900">
                    {post.title}
                  </h3>
                  <span
                    className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${
                      tradeTypeMap[post.trade_type].color
                    }`}
                  >
                    {tradeTypeMap[post.trade_type].label}
                  </span>
                </div>

                <div className="mb-1.5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-xl font-bold text-red-600">¥{post.price}</span>
                    <span className="text-xs text-gray-500">
                      查看: {post.view_count}/{post.view_limit}
                    </span>
                  </div>
                  <span className="text-xs text-gray-400">
                    {getTimeAgo(post.created_at)}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex flex-1 items-center gap-1.5">
                    {post.keywords
                      ?.split(',')
                      .slice(0, 3)
                      .map((keyword, index) => (
                        <span
                          key={`${post.id}-${keyword}-${index}`}
                          className="rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600"
                        >
                          {keyword}
                        </span>
                      ))}
                  </div>
                  <button
                    onClick={(e) => handleQuickTrade(post, e)}
                    disabled={!user || user.points < 1}
                    className={`ml-2 rounded-lg px-4 py-1.5 text-xs font-medium transition ${
                      !user || user.points < 1
                        ? 'cursor-not-allowed bg-gray-300 text-gray-500'
                        : 'bg-green-500 text-white hover:bg-green-600 active:scale-95'
                    }`}
                  >
                    交易
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div ref={loadMoreRef} className="py-6 text-center text-sm text-gray-400">
          {hasMore ? (
            isLoadingMore ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                加载中...
              </span>
            ) : (
              '向下滚动加载更多'
            )
          ) : (
            '已经到底啦'
          )}
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 border-t bg-white">
        <div className="mx-auto max-w-7xl px-4">
          <div className="flex items-center justify-around py-2.5">
            <button onClick={() => navigate('/')} className="flex flex-col items-center text-blue-600">
              <Home className="h-5 w-5" />
              <span className="mt-0.5 text-xs">首页</span>
            </button>
            <button onClick={() => navigate('/publish')} className="flex flex-col items-center text-gray-600">
              <PlusCircle className="h-5 w-5" />
              <span className="mt-0.5 text-xs">发布</span>
            </button>
            <button onClick={() => navigate('/profile')} className="flex flex-col items-center text-gray-600">
              <User className="h-5 w-5" />
              <span className="mt-0.5 text-xs">我的</span>
            </button>
            <button
              onClick={() => {
                if (window.confirm('确定要退出登录吗？')) {
                  logout()
                  navigate('/login')
                }
              }}
              className="flex flex-col items-center text-gray-600"
            >
              <LogOut className="h-5 w-5" />
              <span className="mt-0.5 text-xs">退出</span>
            </button>
          </div>
        </div>
      </div>

      <div className="h-16" />
    </div>
  )
}

function getTimeAgo(dateString: string) {
  const now = Date.now()
  const created = new Date(dateString).getTime()
  const diff = now - created
  const hours = Math.floor(diff / (1000 * 60 * 60))
  if (hours < 1) return '刚刚'
  if (hours < 24) return `${hours}小时前`
  return `${Math.floor(hours / 24)}天前`
}
