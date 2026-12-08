package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.FinanceSummaryResponse;
import fikv.ariseth.dtos.TransactionRequest;
import fikv.ariseth.dtos.TransactionResponse;
import fikv.ariseth.entities.ExpenseCategory;
import fikv.ariseth.entities.FinanceTransaction;
import fikv.ariseth.entities.TransactionType;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.ExpenseCategoryRepository;
import fikv.ariseth.repositories.FinanceTransactionRepository;

@ExtendWith(MockitoExtension.class)
class FinanceServiceCrudTest {

	@Mock private FinanceTransactionRepository transactions;
	@Mock private ExpenseCategoryRepository categories;
	@Mock private ExpenseCategoryService categoryService;
	@Mock private CurrentUserService currentUserService;

	@InjectMocks private FinanceService service;

	private User user;
	private static final LocalDate D = LocalDate.of(2026, 3, 15);

	@BeforeEach
	void setUp() {
		user = new User();
		user.setId(1L);
		lenient().when(currentUserService.requireUser()).thenReturn(user);
		lenient().when(transactions.saveAndFlush(any(FinanceTransaction.class))).thenAnswer(inv -> inv.getArgument(0));
	}

	private static TransactionRequest req(String type, String amount, LocalDate date, String desc, String note, Long cat) {
		return new TransactionRequest(type, amount == null ? null : new BigDecimal(amount), date, desc, note, cat);
	}

	private static void assertStatus(Throwable t, HttpStatus s) {
		assertThat(t).isInstanceOf(ResponseStatusException.class);
		assertThat(((ResponseStatusException) t).getStatusCode()).isEqualTo(s);
	}

	private static FinanceTransaction stored(long id) {
		FinanceTransaction t = new FinanceTransaction();
		t.setId(id);
		t.setType(TransactionType.EXPENSE);
		t.setAmount(new BigDecimal("5.00"));
		t.setDate(D);
		t.setDescription("old");
		return t;
	}

	// ---- create

	@Test
	void createHappyPathNormalisesValues() {
		TransactionResponse r = service.create(req(" EXPENSE ", "12.345", D, "  lunch ", "  ", null));

		assertThat(r.type()).isEqualTo("expense");
		assertThat(r.amount()).isEqualByComparingTo("12.35");
		assertThat(r.amount().scale()).isEqualTo(2);
		assertThat(r.description()).isEqualTo("lunch");
		assertThat(r.note()).isNull();
		assertThat(r.categoryId()).isNull();
		assertThat(r.category()).isNull();
		assertThat(r.date()).isEqualTo(D);
	}

	@Test
	void createAcceptsIncomeCaseInsensitive() {
		assertThat(service.create(req("Income", "1", D, null, null, null)).type()).isEqualTo("income");
	}

	@Test
	void createNullDescriptionBecomesEmptyString() {
		assertThat(service.create(req("expense", "1", D, null, null, null)).description()).isEmpty();
	}

	@Test
	void createRejectsBadOrMissingType() {
		for (String type : new String[] {null, "", "  ", "transfer", "exp"}) {
			assertThatThrownBy(() -> service.create(req(type, "1", D, "x", null, null)))
					.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		}
		verify(transactions, never()).saveAndFlush(any());
	}

	@Test
	void createRejectsNonPositiveOrMissingAmount() {
		for (String amount : new String[] {null, "0", "0.00", "-5", "-0.01"}) {
			assertThatThrownBy(() -> service.create(req("expense", amount, D, "x", null, null)))
					.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		}
	}

	@Test
	void createRejectsAmountThatRoundsToZero() {
		assertThatThrownBy(() -> service.create(req("expense", "0.004", D, "x", null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
	}

	@Test
	void createAmountBoundary() {
		assertThat(service.create(req("expense", "0.005", D, "x", null, null)).amount()).isEqualByComparingTo("0.01");
		assertThat(service.create(req("expense", "9999999999.99", D, "x", null, null)).amount())
				.isEqualByComparingTo("9999999999.99");
		assertThatThrownBy(() -> service.create(req("expense", "10000000000", D, "x", null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
	}

	@Test
	void createRejectsMissingDate() {
		assertThatThrownBy(() -> service.create(req("expense", "1", null, "x", null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
	}

	@Test
	void createRejectsTooLongDescription() {
		assertThatThrownBy(() -> service.create(req("expense", "1", D, "x".repeat(201), null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThat(service.create(req("expense", "1", D, "x".repeat(200), null, null)).description()).hasSize(200);
	}

	@Test
	void createChecksCategoryOwnership() {
		when(categoryService.requireMine(7L, 1L))
				.thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND, "Category not found"));

		assertThatThrownBy(() -> service.create(req("expense", "1", D, "x", null, 7L)))
				.satisfies(t -> assertStatus(t, HttpStatus.NOT_FOUND));
		verify(transactions, never()).saveAndFlush(any());
	}

	@Test
	void createAttachesOwnedCategory() {
		ExpenseCategory c = new ExpenseCategory();
		c.setId(7L);
		c.setName("Food");
		c.setColor("#111111");
		when(categoryService.requireMine(7L, 1L)).thenReturn(c);

		TransactionResponse r = service.create(req("expense", "1", D, "x", "n", 7L));

		assertThat(r.categoryId()).isEqualTo(7L);
		assertThat(r.category().name()).isEqualTo("Food");
		assertThat(r.note()).isEqualTo("n");
	}

	@Test
	void createSetsCurrentUserOnEntity() {
		service.create(req("expense", "1", D, "x", null, null));
		ArgumentCaptor<FinanceTransaction> cap = ArgumentCaptor.forClass(FinanceTransaction.class);
		verify(transactions).saveAndFlush(cap.capture());
		assertThat(cap.getValue().getUser()).isSameAs(user);
	}

	// ---- update

	@Test
	void updateOfForeignTransactionIs404() {
		when(transactions.findByIdAndUserId(5L, 1L)).thenReturn(Optional.empty());
		assertThatThrownBy(() -> service.update(5L, req("expense", "1", D, "x", null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.NOT_FOUND));
	}

	@Test
	void updateReplacesAllFieldsAndClearsCategoryWhenNull() {
		FinanceTransaction t = stored(5);
		ExpenseCategory old = new ExpenseCategory();
		old.setId(3L);
		t.setCategory(old);
		when(transactions.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(t));

		TransactionResponse r = service.update(5L, req("income", "20", D.plusDays(1), "salary", "n", null));

		assertThat(r.type()).isEqualTo("income");
		assertThat(t.getAmount()).isEqualByComparingTo("20");
		assertThat(t.getDate()).isEqualTo(D.plusDays(1));
		assertThat(t.getCategory()).isNull();
		assertThat(t.getDescription()).isEqualTo("salary");
	}

	@Test
	void updateValidatesBeforeSaving() {
		when(transactions.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(stored(5)));
		assertThatThrownBy(() -> service.update(5L, req("expense", "-1", D, "x", null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		verify(transactions, never()).saveAndFlush(any());
	}

	@Test
	void updateChecksNewCategoryOwnership() {
		when(transactions.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(stored(5)));
		when(categoryService.requireMine(9L, 1L))
				.thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND, "Category not found"));
		assertThatThrownBy(() -> service.update(5L, req("expense", "1", D, "x", null, 9L)))
				.satisfies(t -> assertStatus(t, HttpStatus.NOT_FOUND));
	}

	// ---- delete

	@Test
	void deleteRemovesOwnTransaction() {
		FinanceTransaction t = stored(5);
		when(transactions.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(t));
		service.delete(5L);
		verify(transactions).delete(t);
	}

	@Test
	void deleteOfForeignTransactionIs404() {
		when(transactions.findByIdAndUserId(5L, 1L)).thenReturn(Optional.empty());
		assertThatThrownBy(() -> service.delete(5L)).satisfies(t -> assertStatus(t, HttpStatus.NOT_FOUND));
		verify(transactions, never()).delete(any());
	}

	// ---- list / summary

	@Test
	void listUsesOpenEndedRangeWhenBoundsMissing() {
		when(transactions.findInRange(1L, LocalDate.of(1900, 1, 1), LocalDate.of(9999, 12, 31))).thenReturn(List.of(stored(1)));
		assertThat(service.list(null, null)).hasSize(1);
	}

	@Test
	void listPassesGivenBounds() {
		when(transactions.findInRange(1L, D, D.plusDays(3))).thenReturn(List.of());
		assertThat(service.list(D, D.plusDays(3))).isEmpty();
	}

	@Test
	void summaryRejectsBadMonths() {
		for (String m : new String[] {null, "", "2026", "2026-13", "2026-1", "abc", "2026-02-01"}) {
			assertThatThrownBy(() -> service.summary(m)).satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		}
	}

	@Test
	void summaryQueriesWholeMonthIncludingLeapDay() {
		when(transactions.findInRange(1L, LocalDate.of(2028, 2, 1), LocalDate.of(2028, 2, 29))).thenReturn(List.of());
		when(categories.findByUserIdOrderBySortOrderAscIdAsc(1L)).thenReturn(List.of());

		FinanceSummaryResponse s = service.summary(" 2028-02 ");

		assertThat(s.month()).isEqualTo("2028-02");
		assertThat(s.daily()).hasSize(29);
		assertThat(s.balance()).isEqualByComparingTo("0");
	}
}
