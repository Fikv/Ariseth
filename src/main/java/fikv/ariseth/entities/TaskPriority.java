package fikv.ariseth.entities;

public enum TaskPriority {
	LOW,
	MEDIUM,
	HIGH;

	public static TaskPriority fromApi(String raw) {
		if (raw == null || raw.isBlank()) {
			return MEDIUM;
		}
		return TaskPriority.valueOf(raw.trim().toUpperCase());
	}

	public String toApi() {
		return name().toLowerCase();
	}
}
