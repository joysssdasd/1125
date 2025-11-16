import { useState, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'

export interface FeedPost {
  id: string
  title: string
  price: number
  trade_type: number
  view_count: number
  view_limit: number
  created_at: string
  user_id: string
  keywords: string | null
}

interface UsePostsFeedOptions {
  query: string
  tradeType: number | null
  pageSize?: number
}

interface FetchParams {
  append?: boolean
}

const normalizePosts = (data: FeedPost[] | null) =>
  (data ?? []).map((item) => ({
    ...item,
    keywords: item.keywords || ''
  }))

export function usePostsFeed({
  query,
  tradeType,
  pageSize = 30
}: UsePostsFeedOptions) {
  const [posts, setPosts] = useState<FeedPost[]>([])
  const [loading, setLoading] = useState(false)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(true)

  const postsRef = useRef<FeedPost[]>([])
  const queryRef = useRef(query)
  const typeRef = useRef(tradeType)

  queryRef.current = query
  typeRef.current = tradeType

  const rpcFetch = async (append: boolean) => {
    const cursorBefore =
      append && postsRef.current.length
        ? postsRef.current[postsRef.current.length - 1].created_at
        : null

    const { data, error } = await supabase.rpc('search_posts', {
      input_query: queryRef.current.trim() || null,
      input_trade_type: typeRef.current,
      input_limit: pageSize,
      cursor_before: cursorBefore
    })

    if (error) throw error
    return data as FeedPost[]
  }

  const fallbackFetch = async (append: boolean) => {
    const currentLength = postsRef.current.length
    let queryBuilder = supabase
      .from('posts')
      .select('*')
      .eq('status', 1)
      .order('created_at', { ascending: false })

    if (typeRef.current) {
      queryBuilder = queryBuilder.eq('trade_type', typeRef.current)
    }

    if (queryRef.current.trim()) {
      queryBuilder = queryBuilder.or(
        `title.ilike.%${queryRef.current.trim()}%,keywords.ilike.%${queryRef.current.trim()}%`
      )
    }

    if (append) {
      queryBuilder = queryBuilder.range(currentLength, currentLength + pageSize - 1)
    } else {
      queryBuilder = queryBuilder.limit(pageSize)
    }

    const { data, error } = await queryBuilder
    if (error) throw error
    return data as FeedPost[]
  }

  const fetchPosts = useCallback(
    async ({ append = false }: FetchParams = {}) => {
      const shouldToggleLoading = !append
      if (append && (!hasMore || isLoadingMore)) return

      if (append) {
        setIsLoadingMore(true)
      } else {
        setLoading(true)
        postsRef.current = []
      }

      try {
        let data: FeedPost[] = []
        try {
          data = await rpcFetch(append)
        } catch (rpcError) {
          console.warn('search_posts RPC 失败，使用 fallback:', rpcError)
          data = await fallbackFetch(append)
        }

        const normalized = normalizePosts(data)
        postsRef.current = append ? [...postsRef.current, ...normalized] : normalized
        setPosts(postsRef.current)

        const more = normalized.length === pageSize
        setHasMore(more)
      } finally {
        if (append) {
          setIsLoadingMore(false)
        } else if (shouldToggleLoading) {
          setLoading(false)
        }
      }
    },
    [hasMore, isLoadingMore, pageSize]
  )

  const fetchInitial = useCallback(async () => {
    postsRef.current = []
    setHasMore(true)
    await fetchPosts({ append: false })
  }, [fetchPosts])

  const fetchMore = useCallback(async () => {
    if (!hasMore || isLoadingMore) return
    await fetchPosts({ append: true })
  }, [fetchPosts, hasMore, isLoadingMore])

  return {
    posts,
    loading,
    isLoadingMore,
    hasMore,
    fetchInitial,
    fetchMore
  }
}
