package fikv.ariseth.entities;

public enum TaskStatus {
	TODO,
	IN_PROGRESS,
	DONE;

	public static TaskStatus fromApi(String raw) {
		if (raw == null || raw.isBlank()) {
			return TODO;
		}
		return switch (raw.trim().toLowerCase()) {
			case "todo" -> TODO;
			case "progress", "in_progress", "in-progress" -> IN_PROGRESS;
			case "done" -> DONE;
			default -> TaskStatus.valueOf(raw.trim().toUpperCase());
		};
	}

	public String toApi() {
		return switch (this) {
			case TODO -> "todo";
			case IN_PROGRESS -> "progress";
			case DONE -> "done";
		};
	}
}
