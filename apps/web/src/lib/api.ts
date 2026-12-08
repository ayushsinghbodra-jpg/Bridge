import { API_BASE_URL } from "./constants";
import { getAccessToken } from "@/services/storage/authStorage";

class ApiError extends Error{
    constructor (
      public status : number ,
      message : string,
      public errors ?: Array<{
        field : string , message : string
      }>,
    ) {
      super(message);
      this.name= "ApiError";
    }
};

function sanitizePath(path: string): string {
  if (!path) return "/";

  let clean = String(path).trim();

  try {
    clean = decodeURIComponent(clean);
  } catch {
    // Ignore malformed encoding and keep the original string.
  }

  clean = clean.replace(/[“”‘’]/g, "");
  clean = clean.replace(/^\s+|\s+$/g, "");

  if (!clean) return "/";

  if (clean === "/api") return "/";
  if (clean.startsWith("/api/")) {
    clean = clean.slice("/api".length);
  }

  if (!clean.startsWith("/")) {
    clean = `/${clean}`;
  }

  clean = clean.replace(/\/{2,}/g, "/");
  return clean;
}

async function request<T>(path : string , options : RequestInit = {}) : Promise<T> {
  const normalizedPath = sanitizePath(path);
  const url = `${API_BASE_URL}${normalizedPath}`;

  const token = getAccessToken();

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new ApiError(0, "Cannot connect to the Bridge server. Please make sure the backend is running.");
  }

  if (response.status === 204) return undefined as T;
  const contentType = response.headers?.get("content-type");
  if (contentType && !contentType.toLowerCase().includes("json")) {
    throw new ApiError(response.status, "Unexpected server response. Check that the API address points to the Bridge backend.");
  }

  const body = await response.json().catch(() => {
    throw new ApiError(response.status, "The Bridge server returned an invalid response. Please try again.");
  });
  if (!response.ok) {
    const message = typeof body?.message === "string"
      ? body.message
      : Array.isArray(body?.message)
        ? body.message.filter((part: unknown) => typeof part === "string").join(", ")
        : "Request Failed";
    throw new ApiError(response.status, message, body?.errors);
  }
  return body as T;
};


export const api = {
  get :<T>(path : string ) => request<T>(path),
  post : <T>(path : string , data : unknown) =>{
    return request<T>(path , { method : "POST" ,body : JSON.stringify(data)});
  },
  put : <T>(path: string , data:unknown)=>{
    return request<T>(path , { method : "PUT" ,body : JSON.stringify(data)});
  },
  patch: <T>(path: string, data: unknown) =>
    request<T>(path, { method: "PATCH", body: JSON.stringify(data) }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};

export { ApiError };