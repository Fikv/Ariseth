package fikv.ariseth.entities;

import java.time.LocalDate;
import java.time.LocalDateTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

/**
 * A note attached to a task or to a day. Keyed by the note PATH (not the note id) so the
 * link survives "clear notes" and a full re-sync, which recreate note rows with new ids.
 * Exactly one of task / planDate is set (DB check constraint).
 */
@Entity
@Table(name = "note_links")
public class NoteLink extends BaseEntity {

	@ManyToOne(fetch = FetchType.LAZY, optional = false)
	@JoinColumn(name = "user_id", nullable = false)
	private User user;

	@Column(name = "note_path", nullable = false, length = 1024)
	private String notePath;

	@ManyToOne(fetch = FetchType.LAZY)
	@JoinColumn(name = "task_id")
	private Task task;

	@Column(name = "plan_date")
	private LocalDate planDate;

	@Column(name = "created_timestamp", nullable = false)
	private LocalDateTime createdTimestamp;

	@PrePersist
	void onCreate() {
		if (createdTimestamp == null) {
			createdTimestamp = LocalDateTime.now();
		}
	}

	public User getUser() {
		return user;
	}

	public void setUser(User user) {
		this.user = user;
	}

	public String getNotePath() {
		return notePath;
	}

	public void setNotePath(String notePath) {
		this.notePath = notePath;
	}

	public Task getTask() {
		return task;
	}

	public void setTask(Task task) {
		this.task = task;
	}

	public LocalDate getPlanDate() {
		return planDate;
	}

	public void setPlanDate(LocalDate planDate) {
		this.planDate = planDate;
	}

	public LocalDateTime getCreatedTimestamp() {
		return createdTimestamp;
	}
}
