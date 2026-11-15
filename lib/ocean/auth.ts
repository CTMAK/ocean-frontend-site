import { OceanApi } from "./api"

export type OceanUser = { id: string; username: string; admin: boolean }
const tokenKey = "ocean.access-token"
const registrationPath = "/auth/register"

export async function registrationEnabled(signal: AbortSignal) {
  const config = await new OceanApi().request<{ enabled?: boolean }>(
    registrationPath,
    { signal }
  )
  return config?.enabled === true
}

export function register(username: string, password: string) {
  return new OceanApi().request<unknown>(registrationPath, {
    method: "POST",
    body: { username, password }
  })
}

export function storedToken() {
  return sessionStorage.getItem(tokenKey)
}

export function storeToken(token: string | null) {
  if (token) sessionStorage.setItem(tokenKey, token)
  else sessionStorage.removeItem(tokenKey)
}

export async function signIn(username: string, password: string) {
  const guest = new OceanApi()
  const result = await guest.request<{ access_token: string }>("/auth/login", {
    method: "POST",
    body: { username, password }
  })
  const account = await getAccount(new OceanApi(result.access_token))
  return { token: result.access_token, account }
}

export const getAccount = (api: OceanApi) => api.request<OceanUser>("/auth/me")
export const signOut = (api: OceanApi) =>
  api.request<void>("/auth/logout", { method: "POST" })
