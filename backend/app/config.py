from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="NSE_", env_file=".env", extra="ignore")

    mcp_url: str = "https://mcp.nseindia.in/bhavcopy/cm/mcp"
    mcp_timeout_seconds: float = 30.0
    tools_cache_seconds: float = 600.0
    # Tools the upstream marks as not read-only (e.g. force_gc) change state on
    # NSE's server, so they are hidden unless explicitly enabled.
    allow_mutating_tools: bool = False
    frontend_dist: str = "../frontend/dist"


settings = Settings()
