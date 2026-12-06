package fikv.ariseth.entities;

public enum TransactionType {
	EXPENSE,
	INCOME;

	public static TransactionType fromApi(String raw) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		return switch (raw.trim().toLowerCase()) {
			case "expense" -> EXPENSE;
			case "income" -> INCOME;
			default -> null;
		};
	}

	public String toApi() {
		return name().toLowerCase();
	}
}
