import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUser } from '../contexts/UserContext'
import { supabase } from '../lib/supabase'
import { ArrowLeft } from 'lucide-react'
import AIBatchPublish from '../components/AIBatchPublish'

export default function PublishPage() {
  const [activeTab, setActiveTab] = useState<'manual' | 'ai'>('manual')
  const [title, setTitle] = useState('')
  const [keywords, setKeywords] = useState('')
  const [price, setPrice] = useState('')
  const [tradeType, setTradeType] = useState<number>(2)
  const [deliveryDate, setDeliveryDate] = useState('')
  const [extraInfo, setExtraInfo] = useState('')
  const [loading, setLoading] = useState(false)
  const { user, setUser } = useUser()
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return

    if (user.points < 10) {
      alert('积分不足，请先充值')
      return
    }

    setLoading(true)
    try {
      const { error } = await supabase.functions.invoke('publish-post', {
        body: {
          user_id: user.id,
          title,
          keywords,
          price: parseFloat(price),
          trade_type: tradeType,
          delivery_date: deliveryDate || null,
          extra_info: extraInfo || null
        }
      })

      if (error) throw error

      setUser({
        ...user,
        points: user.points - 10,
        total_posts: user.total_posts + 1
      })

      alert('发布成功')
      navigate('/')
    } catch (err: any) {
      alert(err.message || '发布失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="sticky top-0 z-10 border-b bg-white">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-4">
          <button onClick={() => navigate(-1)}>
            <ArrowLeft className="h-6 w-6" />
          </button>
          <h1 className="text-xl font-bold">发布交易信息</h1>
        </div>
      </div>

      <div className="mx-auto max-w-2xl px-4 py-6">
        <div className="mb-4 grid grid-cols-2 gap-2">
          <button
            onClick={() => setActiveTab('manual')}
            className={`rounded-xl py-3 text-sm font-semibold transition ${
              activeTab === 'manual'
                ? 'bg-blue-600 text-white shadow-lg'
                : 'bg-white text-gray-600 shadow-sm'
            }`}
          >
            手动发布
          </button>
          <button
            onClick={() => setActiveTab('ai')}
            className={`rounded-xl py-3 text-sm font-semibold transition ${
              activeTab === 'ai'
                ? 'bg-blue-600 text-white shadow-lg'
                : 'bg-white text-gray-600 shadow-sm'
            }`}
          >
            AI 批量发布
          </button>
        </div>

        <div className="rounded-lg bg-white p-6 shadow-sm">
          {activeTab === 'manual' ? (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700">
                  标题 *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={30}
                  className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:ring-2 focus:ring-blue-500"
                  placeholder="请输入标题（不超过30字）"
                  required
                />
                <div className="mt-1 text-right text-sm text-gray-400">
                  {title.length}/30
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700">
                  关键词 *
                </label>
                <input
                  type="text"
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:ring-2 focus:ring-blue-500"
                  placeholder="请输入 3-5 个关键词，用英文逗号分隔"
                  required
                />
                <div className="mt-1 text-sm text-gray-500">
                  示例：演唱会, 门票, 转让
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700">
                  价格 *
                </label>
                <input
                  type="number"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  step="0.01"
                  min="0"
                  className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:ring-2 focus:ring-blue-500"
                  placeholder="请输入价格"
                  required
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700">
                  交易类型 *
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { value: 1, label: '求购' },
                    { value: 2, label: '出售' },
                    { value: 3, label: '做多' },
                    { value: 4, label: '做空' }
                  ].map((type) => (
                    <button
                      key={type.value}
                      type="button"
                      onClick={() => setTradeType(type.value)}
                      className={`rounded-lg border-2 py-2 transition ${
                        tradeType === type.value
                          ? 'border-blue-600 bg-blue-50 text-blue-600'
                          : 'border-gray-200 text-gray-700'
                      }`}
                    >
                      {type.label}
                    </button>
                  ))}
                </div>
              </div>

              {(tradeType === 3 || tradeType === 4) && (
                <>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-gray-700">
                      交割时间 *
                    </label>
                    <input
                      type="date"
                      value={deliveryDate}
                      onChange={(e) => setDeliveryDate(e.target.value)}
                      min={new Date().toISOString().split('T')[0]}
                      className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-sm font-medium text-gray-700">
                      补充信息 *
                    </label>
                    <input
                      type="text"
                      value={extraInfo}
                      onChange={(e) => setExtraInfo(e.target.value)}
                      maxLength={20}
                      className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:ring-2 focus:ring-blue-500"
                      placeholder="请输入补充信息（不超过20字）"
                      required
                    />
                  </div>
                </>
              )}

              <div className="rounded-lg bg-blue-50 p-4">
                <div className="flex items-center justify-between text-sm text-blue-800">
                  <span>发布费用</span>
                  <span className="text-lg font-bold text-blue-600">10 积分</span>
                </div>
                <div className="mt-1 text-xs text-blue-600">
                  当前积分：{user?.points ?? 0}，发布后可获得 10 次联系方式查看机会
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-blue-600 py-3 font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {loading ? '发布中...' : '确认发布'}
              </button>
            </form>
          ) : (
            <AIBatchPublish
              mode="user"
              userId={user?.id || ''}
              availablePoints={user?.points}
              defaultWechat={user?.wechat_id || ''}
              onUserUpdate={(updated) => setUser(updated)}
              onViewPublished={() => navigate('/profile')}
            />
          )}
        </div>
      </div>
    </div>
  )
}
