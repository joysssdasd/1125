const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS, PUT, DELETE, PATCH',
  'Access-Control-Max-Age': '86400',
  'Access-Control-Allow-Credentials': 'false'
}

const CONFIG = Object.freeze({
  costPerPost: 10,
  maxUserBatch: 50,
  maxAdminBatch: 500,
  userViewLimit: 10,
  adminViewLimit: 100,
  expirationHours: 72
})

const deepseekApiKey = Deno.env.get('DEEPSEEK_API_KEY')

if (!deepseekApiKey) {
  throw new Error('缺少 DEEPSEEK_API_KEY 环境变量')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders })
  }

  try {
    const body = await req.json()
    const { user_id, step } = body

    if (!user_id) throw new Error('缺少用户信息')
    if (!step) throw new Error('缺少操作步骤')

    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const supabaseUrl = Deno.env.get('SUPABASE_URL')

    if (!serviceRoleKey || !supabaseUrl) {
      throw new Error('系统配置错误')
    }

    const user = await fetchUserProfile(supabaseUrl, serviceRoleKey, user_id)
    if (!user) throw new Error('用户不存在')

    const isAdmin = user.role === 'admin' || user.is_admin === true
    const resolvedMode = isAdmin ? 'admin' : 'user'

    if (step === 'parse') {
      const { text_input, trade_type, wechat_id } = body
      if (!text_input || !text_input.trim()) {
        throw new Error('请输入交易描述文本')
      }

      const maxAllowed = isAdmin ? CONFIG.maxAdminBatch : CONFIG.maxUserBatch
      const drafts = await parseDraftsWithAI(text_input, trade_type, maxAllowed)

      return new Response(
        JSON.stringify({
          data: {
            drafts,
            summary: {
              parsed: drafts.length,
              max_allowed: maxAllowed,
              mode: resolvedMode,
              notice: 'AI 结果仅供参考，请在发布前复核标题/价格等关键字段'
            },
            meta: {
              wechat_id: wechat_id || user.wechat_id || null
            }
          }
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      )
    }

    if (step === 'publish') {
      const { drafts } = body
      if (!drafts || !Array.isArray(drafts)) {
        throw new Error('缺少需要发布的草稿')
      }

      const publishResult = await handleBatchPublish({
        drafts,
        user,
        mode: resolvedMode,
        serviceRoleKey,
        supabaseUrl
      })

      return new Response(
        JSON.stringify({
          data: publishResult
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      )
    }

    throw new Error('无效的操作步骤')
  } catch (error) {
    console.error('AI批量发布错误:', error)

    return new Response(
      JSON.stringify({
        error: {
          code: 'AI_BATCH_PUBLISH_FAILED',
          message: error.message || 'AI批量发布失败'
        }
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    )
  }
})

async function fetchUserProfile(
  supabaseUrl: string,
  serviceRoleKey: string,
  userId: string
) {
  const response = await fetch(
    `${supabaseUrl}/rest/v1/users?id=eq.${userId}`,
    {
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey
      }
    }
  )

  if (!response.ok) {
    throw new Error('获取用户信息失败')
  }

  const users = await response.json()
  return users?.[0]
}

async function parseDraftsWithAI(
  textInput: string,
  tradeType: number | null,
  maxAllowed: number
) {
  const prompt = `
你是一个票务/交易信息解析助手，请从文本中拆分可发布的信息并以 JSON 数组返回。

要求：
1. 每条记录包含 title、price、trade_type、keywords（数组）、description。
2. title <= 40 字；price 必须为数字；trade_type: 1=求购,2=出售,3=做多,4=做空。无法判断时使用 ${tradeType || 2}。
3. keywords 需包含城市、艺人/品类、日期等 3~5 个要点。
4. description 包含位置、时间等补充信息，<= 80 字。
5. 仅输出合法 JSON 数组，不要包含额外文字。

输入文本：
${textInput}
  `.trim()

  const aiResponse = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${deepseekApiKey}`
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: '你是一个严谨的结构化提取助手，必须输出可解析的 JSON。'
        },
        { role: 'user', content: prompt }
      ]
    })
  })

  if (!aiResponse.ok) {
    const text = await aiResponse.text()
    throw new Error(`AI解析失败: ${text}`)
  }

  const result = await aiResponse.json()
  const content = result.choices?.[0]?.message?.content || '[]'

  let parsed: any[] = []
  try {
    const jsonMatch = content.match(/\[[\s\S]*\]/)
    parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(content)
  } catch (error) {
    console.error('AI返回解析失败:', content, error)
    throw new Error('AI 未返回有效的 JSON 数据')
  }

  if (!Array.isArray(parsed)) {
    throw new Error('AI 未返回合法的数组数据')
  }

  const sanitized = parsed
    .slice(0, maxAllowed)
    .map((item) => sanitizeDraft(item, tradeType || 2))
    .filter(Boolean)

  return sanitized
}

function sanitizeDraft(draft: any, fallbackTradeType: number): any | null {
  const title = (draft?.title || '').toString().trim()
  const price = Number(draft?.price)
  const derivedTradeType = Number(draft?.trade_type)
  const keywordHint = (draft?.keywords || '').toString()
  const tradeType =
    derivedTradeType ||
    fallbackTradeType ||
    (keywordHint.includes('求购') ? 1 : 2)

  if (!title || !price || price <= 0) {
    return null
  }

  const keywordsArray = Array.isArray(draft?.keywords)
    ? draft.keywords
    : (draft?.keywords || '')
        .toString()
        .split(/[,\s]+/)
        .filter(Boolean)

  return {
    title: title.slice(0, 60),
    price,
    trade_type: tradeType >= 1 && tradeType <= 4 ? tradeType : 2,
    keywords: keywordsArray.slice(0, 5).join(','),
    description: (draft?.description || '').toString().slice(0, 120)
  }
}

async function handleBatchPublish({
  drafts,
  user,
  mode,
  serviceRoleKey,
  supabaseUrl
}: {
  drafts: any[]
  user: any
  mode: 'admin' | 'user'
  serviceRoleKey: string
  supabaseUrl: string
}) {
  const maxAllowed = mode === 'admin' ? CONFIG.maxAdminBatch : CONFIG.maxUserBatch
  if (drafts.length > maxAllowed) {
    throw new Error(`单次最多可发布 ${maxAllowed} 条信息`)
  }

  const sanitizedDrafts = drafts.map((draft) => sanitizeDraft(draft, 2)).filter(Boolean)

  if (sanitizedDrafts.length === 0) {
    throw new Error('没有可发布的有效草稿')
  }

  const availablePoints = user.points || 0
  if (mode === 'user' && sanitizedDrafts.length * CONFIG.costPerPost > availablePoints) {
    throw new Error('积分不足，无法发布这么多信息')
  }

  const payload = sanitizedDrafts.map((draft) => ({
    user_id: user.id,
    title: draft.title,
    price: draft.price,
    keywords: draft.keywords,
    trade_type: draft.trade_type,
    extra_info: draft.description || null,
    view_limit: mode === 'admin' ? CONFIG.adminViewLimit : CONFIG.userViewLimit,
    view_count: 0,
    deal_count: 0,
    status: 1,
    expire_at: new Date(Date.now() + CONFIG.expirationHours * 60 * 60 * 1000).toISOString()
  }))

  const insertedPosts: any[] = []
  const errors: any[] = []

  const chunkSize = 200
  for (let i = 0; i < payload.length; i += chunkSize) {
    const chunk = payload.slice(i, i + chunkSize)
    try {
      const response = await fetch(`${supabaseUrl}/rest/v1/posts`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceRoleKey}`,
          apikey: serviceRoleKey,
          'Content-Type': 'application/json',
          Prefer: 'return=representation'
        },
        body: JSON.stringify(chunk)
      })

      if (!response.ok) {
        const text = await response.text()
        errors.push({ index: `${i}-${i + chunk.length}`, error: text })
        continue
      }

      const data = await response.json()
      insertedPosts.push(...data)
    } catch (error) {
      console.error('批量插入失败:', error)
      errors.push({
        index: `${i}-${i + chunk.length}`,
        error: error.message || '插入失败'
      })
    }
  }

  const successCount = insertedPosts.length
  let pointsDeducted = 0
  let updatedUser = user
  let currentPoints = user.points || 0

  if (successCount > 0) {
    await updateTotalPosts(
      supabaseUrl,
      serviceRoleKey,
      user.id,
      (user.total_posts || 0) + successCount
    )

    if (mode === 'user') {
      const totalCost = successCount * CONFIG.costPerPost
      currentPoints = await deductPoints({
        supabaseUrl,
        serviceRoleKey,
        user,
        cost: totalCost,
        description: `AI批量发布 ${successCount} 条信息`
      })
      pointsDeducted = totalCost
    }

    await handleInvitationReward(
      supabaseUrl,
      serviceRoleKey,
      user,
      successCount,
      currentPoints
    )

    updatedUser = await fetchUserProfile(supabaseUrl, serviceRoleKey, user.id)
  }

  return {
    success_count: successCount,
    total_count: drafts.length,
    errors: errors.length ? errors : null,
    points_deducted: pointsDeducted,
    mode,
    updated_user: updatedUser,
    message:
      successCount > 0
        ? `成功发布 ${successCount} 条，失败 ${drafts.length - successCount} 条`
        : '未能发布任何信息'
  }
}

async function updateTotalPosts(
  supabaseUrl: string,
  serviceRoleKey: string,
  userId: string,
  totalPosts: number
) {
  await fetch(`${supabaseUrl}/rest/v1/users?id=eq.${userId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ total_posts: totalPosts })
  })
}

async function deductPoints({
  supabaseUrl,
  serviceRoleKey,
  user,
  cost,
  description
}: {
  supabaseUrl: string
  serviceRoleKey: string
  user: any
  cost: number
  description: string
}): Promise<number> {
  const newPoints = (user.points || 0) - cost
  if (newPoints < 0) {
    throw new Error('积分不足')
  }

  await fetch(`${supabaseUrl}/rest/v1/users?id=eq.${user.id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ points: newPoints })
  })

  await fetch(`${supabaseUrl}/rest/v1/point_transactions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      user_id: user.id,
      change_type: 2,
      change_amount: -cost,
      balance_after: newPoints,
      description
    })
  })

  return newPoints
}

async function handleInvitationReward(
  supabaseUrl: string,
  serviceRoleKey: string,
  user: any,
  successCount: number,
  currentPoints: number
) {
  if ((user.total_posts || 0) > 0 || successCount === 0) {
    return
  }

  const invitationResponse = await fetch(
    `${supabaseUrl}/rest/v1/invitations?invitee_id=eq.${user.id}&has_posted=eq.false`,
    {
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey
      }
    }
  )

  if (!invitationResponse.ok) {
    return
  }

  const invitations = await invitationResponse.json()
  if (!invitations || invitations.length === 0) {
    return
  }

  const invitation = invitations[0]

  const inviterResponse = await fetch(
    `${supabaseUrl}/rest/v1/users?invite_code=eq.${invitation.inviter_code}`,
    {
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey
      }
    }
  )

  if (!inviterResponse.ok) {
    return
  }

  const inviters = await inviterResponse.json()
  const inviter = inviters?.[0]
  if (!inviter) {
    return
  }

  const inviterNewPoints = (inviter.points || 0) + 10
  await fetch(`${supabaseUrl}/rest/v1/users?id=eq.${inviter.id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      points: inviterNewPoints,
      total_invites: (inviter.total_invites || 0) + 1
    })
  })

  await fetch(`${supabaseUrl}/rest/v1/point_transactions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      user_id: inviter.id,
      change_type: 4,
      change_amount: 10,
      balance_after: inviterNewPoints,
      description: `邀请用户 ${user.phone || ''} 首次发布奖励`
    })
  })

  const inviteeNewPoints = currentPoints + 30
  await fetch(`${supabaseUrl}/rest/v1/users?id=eq.${user.id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ points: inviteeNewPoints })
  })

  await fetch(`${supabaseUrl}/rest/v1/point_transactions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      user_id: user.id,
      change_type: 4,
      change_amount: 30,
      balance_after: inviteeNewPoints,
      description: '首次发布邀请奖励'
    })
  })

  await fetch(`${supabaseUrl}/rest/v1/invitations?id=eq.${invitation.id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      has_posted: true,
      reward_sent: true,
      completed_at: new Date().toISOString()
    })
  })
}
