package fikv.ariseth.entities;

import java.time.LocalDateTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Lob;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

@Entity
@Table(name = "notes")
public class Note extends BaseEntity {

	@ManyToOne(fetch = FetchType.LAZY, optional = false)
	@JoinColumn(name = "user_id", nullable = false)
	private User user;

	@Column(name = "path", nullable = false, length = 1024)
	private String path;

	@Column(name = "title", nullable = false, length = 255)
	private String title;

	@Lob
	@Column(name = "body", nullable = false, columnDefinition = "text")
	private String body;

	@Column(name = "content_hash", nullable = false, length = 64)
	private String contentHash;

	@Column(name = "dropbox_rev", length = 64)
	private String dropboxRev;

	@Column(name = "dropbox_modified")
	private LocalDateTime dropboxModified;

	@Column(name = "tags", length = 500)
	private String tags;

	@Column(name = "created_timestamp", nullable = false)
	private LocalDateTime createdTimestamp;

	@Column(name = "updated_timestamp", nullable = false)
	private LocalDateTime updatedTimestamp;

	@PrePersist
	void onCreate() {
		LocalDateTime now = LocalDateTime.now();
		if (createdTimestamp == null) {
			createdTimestamp = now;
		}
		updatedTimestamp = now;
	}

	@PreUpdate
	void onUpdate() {
		updatedTimestamp = LocalDateTime.now();
	}

	public User getUser() {
		return user;
	}

	public void setUser(User user) {
		this.user = user;
	}

	public String getPath() {
		return path;
	}

	public void setPath(String path) {
		this.path = path;
	}

	public String getTitle() {
		return title;
	}

	public void setTitle(String title) {
		this.title = title;
	}

	public String getBody() {
		return body;
	}

	public void setBody(String body) {
		this.body = body;
	}

	public String getContentHash() {
		return contentHash;
	}

	public void setContentHash(String contentHash) {
		this.contentHash = contentHash;
	}

	public String getDropboxRev() {
		return dropboxRev;
	}

	public void setDropboxRev(String dropboxRev) {
		this.dropboxRev = dropboxRev;
	}

	public LocalDateTime getDropboxModified() {
		return dropboxModified;
	}

	public void setDropboxModified(LocalDateTime dropboxModified) {
		this.dropboxModified = dropboxModified;
	}

	public String getTags() {
		return tags;
	}

	public void setTags(String tags) {
		this.tags = tags;
	}

	public LocalDateTime getCreatedTimestamp() {
		return createdTimestamp;
	}

	public void setCreatedTimestamp(LocalDateTime createdTimestamp) {
		this.createdTimestamp = createdTimestamp;
	}

	public LocalDateTime getUpdatedTimestamp() {
		return updatedTimestamp;
	}

	public void setUpdatedTimestamp(LocalDateTime updatedTimestamp) {
		this.updatedTimestamp = updatedTimestamp;
	}
}
