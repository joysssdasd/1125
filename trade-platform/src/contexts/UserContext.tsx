import React, { createContext, useContext, useState, useEffect } from 'react'

interface User {
  id: string
  phone: string
  wechat_id: string
  invite_code: string
  points: number
  deal_rate: number
  total_posts: number
  total_deals: number
  total_invites: number
  is_admin: boolean
  role?: string
  status: number
}

interface UserContextType {
  user: User | null
  setUser: (user: User | null) => void
  logout: () => void
}

const UserContext = createContext<UserContextType | undefined>(undefined)

export function UserProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)

  useEffect(() => {
    // 从本地存储加载用户信息
    const savedUser = localStorage.getItem('trade_platform_user')
    if (savedUser) {
      setUser(JSON.parse(savedUser))
    }
  }, [])

  const updateUser = (newUser: User | null) => {
    setUser(newUser)
    if (newUser) {
      localStorage.setItem('trade_platform_user', JSON.stringify(newUser))
    } else {
      localStorage.removeItem('trade_platform_user')
    }
  }

  const logout = () => {
    updateUser(null)
  }

  return (
    <UserContext.Provider value={{ user, setUser: updateUser, logout }}>
      {children}
    </UserContext.Provider>
  )
}

export function useUser() {
  const context = useContext(UserContext)
  if (context === undefined) {
    throw new Error('useUser must be used within a UserProvider')
  }
  return context
}
