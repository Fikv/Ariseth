package fikv.ariseth.controllers;

import java.time.LocalDate;
import java.util.List;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import fikv.ariseth.dtos.FinanceSummaryResponse;
import fikv.ariseth.dtos.TransactionRequest;
import fikv.ariseth.dtos.TransactionResponse;
import fikv.ariseth.services.FinanceService;

@RestController
@RequestMapping("api/v1")
public class FinanceController {

	private final FinanceService service;

	public FinanceController(FinanceService service) {
		this.service = service;
	}

	@GetMapping("/transactions")
	public List<TransactionResponse> list(
			@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
			@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to
	) {
		return service.list(from, to);
	}

	@PostMapping("/transactions")
	@ResponseStatus(HttpStatus.CREATED)
	public TransactionResponse create(@RequestBody TransactionRequest body) {
		return service.create(body);
	}

	@PutMapping("/transactions/{id}")
	public TransactionResponse update(@PathVariable Long id, @RequestBody TransactionRequest body) {
		return service.update(id, body);
	}

	@DeleteMapping("/transactions/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	public void delete(@PathVariable Long id) {
		service.delete(id);
	}

	@GetMapping("/finance/summary")
	public FinanceSummaryResponse summary(@RequestParam String month) {
		return service.summary(month);
	}
}
