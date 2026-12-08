package fikv.ariseth.it;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;

class FinanceIT extends AbstractIT {

	private static Map<String, Object> tx(String type, Object amount, String date, Long categoryId) {
		Map<String, Object> m = new HashMap<>();
		m.put("type", type);
		m.put("amount", amount);
		m.put("date", date);
		m.put("description", "d");
		m.put("categoryId", categoryId);
		return m;
	}

	private long categoryId(TestUser u, String name) throws Exception {
		JsonNode list = body(getAs(u, "/api/v1/expense-categories").andReturn());
		for (JsonNode c : list) {
			if (c.get("name").asText().equals(name)) {
				return c.get("id").asLong();
			}
		}
		throw new AssertionError("no category " + name);
	}

	@Test
	void expenseCategoriesSeededOnFirstGetAndCrud() throws Exception {
		TestUser u = registerAndLogin();
		getAs(u, "/api/v1/expense-categories").andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(7)))
				.andExpect(jsonPath("$[0].name").value("Jedzenie"))
				.andExpect(jsonPath("$[6].name").value("Inne"));
		getAs(u, "/api/v1/expense-categories").andExpect(jsonPath("$", hasSize(7)));

		long id = create(u, "/api/v1/expense-categories", Map.of("name", "Pets", "color", "#abcdef", "monthlyBudget", 150));
		putAs(u, "/api/v1/expense-categories/" + id, Map.of("monthlyBudget", 200.5))
				.andExpect(jsonPath("$.monthlyBudget").value(200.5)).andExpect(jsonPath("$.name").value("Pets"));
		// negative budget clears it
		putAs(u, "/api/v1/expense-categories/" + id, Map.of("monthlyBudget", -1))
				.andExpect(jsonPath("$.monthlyBudget").doesNotExist());
		postAs(u, "/api/v1/expense-categories", Map.of("name", "pets")).andExpect(status().isConflict());
		postAs(u, "/api/v1/expense-categories", Map.of("name", " ")).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/expense-categories", Map.of("name", "X", "color", "nope")).andExpect(status().isBadRequest());
		deleteAs(u, "/api/v1/expense-categories/" + id).andExpect(status().isNoContent());
		getAs(u, "/api/v1/expense-categories").andExpect(jsonPath("$", hasSize(7)));
	}

	@Test
	void transactionCrud() throws Exception {
		TestUser u = registerAndLogin();
		long food = categoryId(u, "Jedzenie");
		long id = body(postAs(u, "/api/v1/transactions", tx("expense", 12.345, "2026-02-10", food))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.type").value("expense"))
				.andExpect(jsonPath("$.amount").value(12.35))
				.andExpect(jsonPath("$.categoryId").value(food))
				.andExpect(jsonPath("$.category.name").value("Jedzenie"))
				.andReturn()).get("id").asLong();

		getAs(u, "/api/v1/transactions").andExpect(jsonPath("$", hasSize(1)));
		getAs(u, "/api/v1/transactions?from=2026-03-01").andExpect(jsonPath("$", hasSize(0)));
		getAs(u, "/api/v1/transactions?from=2026-02-01&to=2026-02-28").andExpect(jsonPath("$", hasSize(1)));

		// PUT replaces the whole transaction; null category clears it
		putAs(u, "/api/v1/transactions/" + id, tx("income", 99, "2026-02-11", null))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.type").value("income"))
				.andExpect(jsonPath("$.amount").value(99.0))
				.andExpect(jsonPath("$.categoryId").doesNotExist());

		deleteAs(u, "/api/v1/transactions/" + id).andExpect(status().isNoContent());
		getAs(u, "/api/v1/transactions").andExpect(jsonPath("$", hasSize(0)));
		deleteAs(u, "/api/v1/transactions/" + id).andExpect(status().isNotFound());
	}

	@Test
	void transactionValidation() throws Exception {
		TestUser u = registerAndLogin();
		postAs(u, "/api/v1/transactions", tx("expense", 0, "2026-02-10", null)).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/transactions", tx("expense", -5, "2026-02-10", null)).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/transactions", tx("expense", 0.001, "2026-02-10", null)).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/transactions", tx("expense", null, "2026-02-10", null)).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/transactions", tx("expense", 5, null, null)).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/transactions", tx("gift", 5, "2026-02-10", null)).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/transactions", tx("expense", 5, "2026-02-10", 99999999L)).andExpect(status().isNotFound());
		Map<String, Object> longDesc = tx("expense", 5, "2026-02-10", null);
		longDesc.put("description", "x".repeat(201));
		postAs(u, "/api/v1/transactions", longDesc).andExpect(status().isBadRequest());
		postAs(u, "/api/v1/transactions", tx("expense", 5, "not-a-date", null)).andExpect(status().isBadRequest());
		getAs(u, "/api/v1/transactions").andExpect(jsonPath("$", hasSize(0)));
	}

	@Test
	void summaryForKnownDataset() throws Exception {
		TestUser u = registerAndLogin();
		long food = categoryId(u, "Jedzenie");
		long transport = categoryId(u, "Transport");
		putAs(u, "/api/v1/expense-categories/" + food, Map.of("monthlyBudget", 300)).andExpect(status().isOk());

		postAs(u, "/api/v1/transactions", tx("income", 1000, "2026-03-01", null)).andExpect(status().isCreated());
		postAs(u, "/api/v1/transactions", tx("expense", 100.50, "2026-03-05", food)).andExpect(status().isCreated());
		postAs(u, "/api/v1/transactions", tx("expense", 30, "2026-03-05", food)).andExpect(status().isCreated());
		postAs(u, "/api/v1/transactions", tx("expense", 20, "2026-03-31", null)).andExpect(status().isCreated());
		// other months must not count
		postAs(u, "/api/v1/transactions", tx("expense", 77, "2026-02-28", food)).andExpect(status().isCreated());
		postAs(u, "/api/v1/transactions", tx("expense", 88, "2026-04-01", transport)).andExpect(status().isCreated());

		JsonNode s = body(getAs(u, "/api/v1/finance/summary?month=2026-03").andExpect(status().isOk())
				.andExpect(jsonPath("$.month").value("2026-03"))
				.andExpect(jsonPath("$.spent").value(150.5))
				.andExpect(jsonPath("$.income").value(1000.0))
				.andExpect(jsonPath("$.balance").value(849.5))
				.andExpect(jsonPath("$.budgetTotal").value(300.0))
				.andExpect(jsonPath("$.daily", hasSize(31)))
				.andExpect(jsonPath("$.daily[4].date").value("2026-03-05"))
				.andExpect(jsonPath("$.daily[4].spent").value(130.5))
				.andExpect(jsonPath("$.daily[30].spent").value(20.0))
				.andReturn());
		JsonNode by = s.get("byCategory");
		org.assertj.core.api.Assertions.assertThat(by).hasSize(8); // 7 seeded + "Bez kategorii"
		org.assertj.core.api.Assertions.assertThat(by.get(0).get("name").asText()).isEqualTo("Jedzenie");
		org.assertj.core.api.Assertions.assertThat(by.get(0).get("spent").decimalValue()).isEqualByComparingTo("130.50");
		org.assertj.core.api.Assertions.assertThat(by.get(0).get("budget").decimalValue()).isEqualByComparingTo("300");
		org.assertj.core.api.Assertions.assertThat(by.get(7).get("name").asText()).isEqualTo("Bez kategorii");
		org.assertj.core.api.Assertions.assertThat(by.get(7).get("spent").decimalValue()).isEqualByComparingTo("20");

		getAs(u, "/api/v1/finance/summary?month=2026-05").andExpect(jsonPath("$.spent").value(0.0))
				.andExpect(jsonPath("$.balance").value(0.0));
		getAs(u, "/api/v1/finance/summary?month=garbage").andExpect(status().isBadRequest());
	}

	@Test
	void deletingCategoryNullsCategoryOnTransactions() throws Exception {
		TestUser u = registerAndLogin();
		long cat = create(u, "/api/v1/expense-categories", Map.of("name", "Temp"));
		long txId = create(u, "/api/v1/transactions", tx("expense", 10, "2026-03-03", cat));

		deleteAs(u, "/api/v1/expense-categories/" + cat).andExpect(status().isNoContent());

		getAs(u, "/api/v1/transactions").andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)))
				.andExpect(jsonPath("$[0].id").value(txId))
				.andExpect(jsonPath("$[0].categoryId").doesNotExist());
		getAs(u, "/api/v1/finance/summary?month=2026-03").andExpect(jsonPath("$.spent").value(10.0))
				.andExpect(jsonPath("$.byCategory[?(@.name=='Bez kategorii')].spent").value(10.0));
	}
}
