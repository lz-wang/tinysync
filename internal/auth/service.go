package auth

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"time"
)

// Service 是认证应用服务：REST / Web UI / CLI 共用的业务
// 入口。密码策略、session 生命周期与 scope 授权语义都在此层判定，
// 不进入 HTTP middleware。
type Service struct {
	repo Repository
	// Now 返回当前时间；默认 UTC time.Now，测试可注入固定时钟。
	Now func() time.Time
}

// NewService 构造认证应用服务。
func NewService(repo Repository) *Service {
	return &Service{
		repo: repo,
		Now:  func() time.Time { return time.Now().UTC() },
	}
}

// SetAdminPassword 创建或替换管理员密码（首次 bootstrap、遗忘后
// reset 与 rotation 共用入口），并原子废弃全部 Web Session。
func (s *Service) SetAdminPassword(ctx context.Context, password string) error {
	hash, err := HashPassword(password)
	if err != nil {
		return err
	}
	if err := s.repo.SetAdminPassword(ctx, hash, s.Now()); err != nil {
		return fmt.Errorf("set admin password: %w", err)
	}
	return nil
}

// AdminConfigured 报告管理员密码是否已初始化。
func (s *Service) AdminConfigured(ctx context.Context) (bool, error) {
	return s.repo.AdminConfigured(ctx)
}

// AdminProfile 返回唯一管理员的可展示资料；不会返回 password hash。
func (s *Service) AdminProfile(ctx context.Context) (AdminCredential, error) {
	return s.repo.GetAdminCredential(ctx)
}

// ChangeAdminPassword 验证当前密码后替换密码，并废弃所有既有会话。
func (s *Service) ChangeAdminPassword(ctx context.Context, current, next string) error {
	cred, err := s.repo.GetAdminCredential(ctx)
	if err != nil {
		return err
	}
	ok, err := VerifyPassword(current, cred.PasswordHash)
	if err != nil || !ok {
		return ErrInvalidCredentials
	}
	return s.SetAdminPassword(ctx, next)
}

// SetAdminAvatar 保存已验证的头像 data URL；空字符串移除头像。
func (s *Service) SetAdminAvatar(ctx context.Context, avatar string) error {
	if len(avatar) > 512*1024 || (avatar != "" && !(strings.HasPrefix(avatar, "data:image/jpeg;base64,") || strings.HasPrefix(avatar, "data:image/png;base64,") || strings.HasPrefix(avatar, "data:image/webp;base64,"))) {
		return ErrInvalidInput
	}
	return s.repo.SetAdminAvatar(ctx, avatar, s.Now())
}

// GenerateInitialPassword 生成适合首次启动打印给 operator 的高熵密码。
func GenerateInitialPassword() (string, error) {
	buf := make([]byte, 18)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// Login 校验密码并创建 Web Session：返回会话元数据与 raw session
// token——raw 只在此返回一次，之后无法取回。admin 未初始化、密码
// 错误与 hash 损坏统一返回 ErrInvalidCredentials，不区分具体原因。
func (s *Service) Login(ctx context.Context, password string) (WebSession, string, error) {
	// 与设置密码同策略的输入上限：超长输入不进入 KDF，统一按凭据
	// 错误返回，不暴露策略细节。
	if len(password) > maxPasswordBytes {
		return WebSession{}, "", ErrInvalidCredentials
	}

	// 顺手清理过期会话；清理失败不阻断登录（下次登录再清）。
	_, _ = s.repo.DeleteExpiredSessions(ctx, s.Now())

	cred, err := s.repo.GetAdminCredential(ctx)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return WebSession{}, "", ErrInvalidCredentials
		}
		return WebSession{}, "", err
	}
	ok, err := VerifyPassword(password, cred.PasswordHash)
	if err != nil {
		// 存量 hash 损坏按凭据错误处理，不向调用方暴露内部格式。
		return WebSession{}, "", ErrInvalidCredentials
	}
	if !ok {
		return WebSession{}, "", ErrInvalidCredentials
	}

	raw, hash, err := newSessionToken()
	if err != nil {
		return WebSession{}, "", err
	}
	id, err := newSessionID()
	if err != nil {
		return WebSession{}, "", err
	}
	now := s.Now()
	session := WebSession{ID: id, CreatedAt: now, ExpiresAt: now.Add(SessionTTL)}
	if err := s.repo.CreateSession(ctx, session, hash); err != nil {
		return WebSession{}, "", fmt.Errorf("create web session: %w", err)
	}
	return session, raw, nil
}

// Logout 删除当前会话（会话已不存在时幂等成功）。
func (s *Service) Logout(ctx context.Context, sessionID string) error {
	return s.repo.DeleteSession(ctx, sessionID)
}

// AuthenticateSession 校验 raw session token 并返回 admin principal。
// token 不存在与已过期统一返回 ErrUnauthorized；过期会话同时删除。
func (s *Service) AuthenticateSession(ctx context.Context, rawToken string) (Principal, WebSession, error) {
	session, err := s.repo.GetSessionByHash(ctx, HashSessionToken(rawToken))
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return Principal{}, WebSession{}, ErrUnauthorized
		}
		return Principal{}, WebSession{}, err
	}
	if !s.Now().Before(session.ExpiresAt) {
		_ = s.repo.DeleteSession(ctx, session.ID)
		return Principal{}, WebSession{}, ErrUnauthorized
	}
	return SessionPrincipal(), session, nil
}

// SessionPrincipal 返回具有读写权限的管理员会话主体。
func SessionPrincipal() Principal {
	return Principal{
		Kind:      PrincipalKindWebSession,
		SubjectID: AdminSubject,
		Scopes:    []Scope{ScopeWrite},
	}
}

// Authorize 允许读写令牌访问只读接口。未知权限一律拒绝。
func Authorize(p Principal, required Scope) bool {
	if !required.Valid() {
		return false
	}
	for _, scope := range p.Scopes {
		if scope == ScopeWrite || scope == required {
			return true
		}
	}
	return false
}

// CreateAPITokenInput 是创建 API Token 的输入。
type CreateAPITokenInput struct {
	Name      string
	Scopes    []Scope
	ExpiresAt *time.Time
}

// CreateAPIToken 校验名称、权限和过期时间。完整令牌仅在创建时返回一次。
func (s *Service) CreateAPIToken(ctx context.Context, input CreateAPITokenInput) (APIToken, string, error) {
	name := strings.TrimSpace(input.Name)
	if err := ValidateTokenName(name); err != nil {
		return APIToken{}, "", err
	}
	scopes, err := NormalizeScopes(input.Scopes)
	if err != nil {
		return APIToken{}, "", err
	}
	if input.ExpiresAt != nil && !input.ExpiresAt.After(s.Now()) {
		return APIToken{}, "", fmt.Errorf("%w: expires_at must be in the future", ErrInvalidInput)
	}
	raw, hash, err := newAPITokenSecret()
	if err != nil {
		return APIToken{}, "", err
	}
	id, err := newTokenID()
	if err != nil {
		return APIToken{}, "", err
	}
	now := s.Now()
	expires := cloneUTCTime(input.ExpiresAt)
	token := APIToken{
		ID:        id,
		Name:      name,
		Prefix:    DisplayPrefix(raw),
		Scopes:    scopes,
		CreatedAt: now,
		ExpiresAt: expires,
	}
	if err := s.repo.CreateAPIToken(ctx, token, hash); err != nil {
		return APIToken{}, "", fmt.Errorf("create api token: %w", err)
	}
	return token, raw, nil
}

// ListAPITokens 返回权限有效的令牌元数据，不包含完整令牌或哈希值。
func (s *Service) ListAPITokens(ctx context.Context) ([]APIToken, error) {
	return s.repo.ListAPITokens(ctx)
}

// RevokeAPIToken 幂等软撤销；撤销立即生效（后续认证 401）。
// 不存在的 ID 返回 ErrNotFound。
func (s *Service) RevokeAPIToken(ctx context.Context, id string) error {
	if err := s.repo.RevokeAPIToken(ctx, id, s.Now()); err != nil {
		return err
	}
	return nil
}

// AuthenticateAPIToken 校验 raw Bearer token 并返回 principal。
// 不存在、已过期、已撤销统一返回 ErrUnauthorized。认证同时节流
// 更新 last_used_at（失败不影响认证结果）。
func (s *Service) AuthenticateAPIToken(ctx context.Context, raw string) (Principal, APIToken, error) {
	token, err := s.repo.GetAPITokenByHash(ctx, HashAPIToken(raw))
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return Principal{}, APIToken{}, ErrUnauthorized
		}
		return Principal{}, APIToken{}, err
	}
	if !token.Active(s.Now()) {
		return Principal{}, APIToken{}, ErrUnauthorized
	}
	_ = s.repo.TouchAPITokenLastUsed(ctx, token.ID, s.Now())
	return Principal{
		Kind:      PrincipalKindAPIToken,
		SubjectID: token.ID,
		Scopes:    token.Scopes,
	}, token, nil
}

// cloneUTCTime 复制时间指针并归一为 UTC；nil 保持 nil。
func cloneUTCTime(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	utc := t.UTC()
	return &utc
}
