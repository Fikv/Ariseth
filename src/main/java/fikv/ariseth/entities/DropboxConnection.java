package fikv.ariseth.entities;

import java.time.LocalDateTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Lob;
import jakarta.persistence.OneToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

@Entity
@Table(name = "dropbox_connections")
public class DropboxConnection extends BaseEntity {

	@OneToOne(fetch = FetchType.LAZY, optional = false)
	@JoinColumn(name = "user_id", nullable = false, unique = true)
	private User user;

	@Column(name = "account_id", length = 64)
	private String accountId;

	@Lob
	@Column(name = "access_token", nullable = false, columnDefinition = "text")
	private String accessToken;

	@Lob
	@Column(name = "refresh_token", columnDefinition = "text")
	private String refreshToken;

	@Column(name = "expires_at")
	private LocalDateTime expiresAt;

	@Lob
	@Column(name = "cursor_token", columnDefinition = "text")
	private String cursorToken;

	@Column(name = "root_path", nullable = false, length = 512)
	private String rootPath = "/DropsyncFiles";

	@Column(name = "connected_at", nullable = false)
	private LocalDateTime connectedAt;

	@Column(name = "updated_at", nullable = false)
	private LocalDateTime updatedAt;

	@Column(name = "last_sync_at")
	private LocalDateTime lastSyncAt;

	@Column(name = "last_sync_error", length = 500)
	private String lastSyncError;

	/** space-separated OAuth scopes Dropbox granted (null for connections made before this was stored) */
	@Column(name = "granted_scope", length = 1000)
	private String grantedScope;

	@PrePersist
	void onCreate() {
		LocalDateTime now = LocalDateTime.now();
		if (connectedAt == null) {
			connectedAt = now;
		}
		updatedAt = now;
	}

	@PreUpdate
	void onUpdate() {
		updatedAt = LocalDateTime.now();
	}

	public User getUser() {
		return user;
	}

	public void setUser(User user) {
		this.user = user;
	}

	public String getAccountId() {
		return accountId;
	}

	public void setAccountId(String accountId) {
		this.accountId = accountId;
	}

	public String getAccessToken() {
		return accessToken;
	}

	public void setAccessToken(String accessToken) {
		this.accessToken = accessToken;
	}

	public String getRefreshToken() {
		return refreshToken;
	}

	public void setRefreshToken(String refreshToken) {
		this.refreshToken = refreshToken;
	}

	public LocalDateTime getExpiresAt() {
		return expiresAt;
	}

	public void setExpiresAt(LocalDateTime expiresAt) {
		this.expiresAt = expiresAt;
	}

	public String getCursorToken() {
		return cursorToken;
	}

	public void setCursorToken(String cursorToken) {
		this.cursorToken = cursorToken;
	}

	public String getRootPath() {
		return rootPath;
	}

	public void setRootPath(String rootPath) {
		this.rootPath = rootPath;
	}

	public LocalDateTime getConnectedAt() {
		return connectedAt;
	}

	public void setConnectedAt(LocalDateTime connectedAt) {
		this.connectedAt = connectedAt;
	}

	public LocalDateTime getUpdatedAt() {
		return updatedAt;
	}

	public void setUpdatedAt(LocalDateTime updatedAt) {
		this.updatedAt = updatedAt;
	}

	public LocalDateTime getLastSyncAt() {
		return lastSyncAt;
	}

	public void setLastSyncAt(LocalDateTime lastSyncAt) {
		this.lastSyncAt = lastSyncAt;
	}

	public String getLastSyncError() {
		return lastSyncError;
	}

	public void setLastSyncError(String lastSyncError) {
		this.lastSyncError = lastSyncError;
	}

	public String getGrantedScope() {
		return grantedScope;
	}

	public void setGrantedScope(String grantedScope) {
		this.grantedScope = grantedScope;
	}

	public boolean canWrite() {
		return grantedScope != null && (" " + grantedScope + " ").contains(" files.content.write ");
	}
}
