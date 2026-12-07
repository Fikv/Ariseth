package fikv.ariseth.controllers;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import fikv.ariseth.dtos.JournalEntryRequest;
import fikv.ariseth.dtos.JournalEntryResponse;
import fikv.ariseth.dtos.JournalListItem;
import fikv.ariseth.dtos.JournalStatsResponse;
import fikv.ariseth.services.JournalService;
import fikv.ariseth.services.JournalVaultNotConnectedException;

@RestController
@RequestMapping("api/v1/journal")
public class JournalController {

	private final JournalService service;

	public JournalController(JournalService service) {
		this.service = service;
	}

	@GetMapping
	public List<JournalListItem> list(
			@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
			@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to
	) {
		return service.list(from, to);
	}

	@GetMapping("/stats")
	public JournalStatsResponse stats() {
		return service.stats();
	}

	@GetMapping("/{date}")
	public JournalEntryResponse get(@PathVariable @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
		return service.get(date);
	}

	@PutMapping("/{date}")
	public JournalEntryResponse save(
			@PathVariable @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
			@RequestBody JournalEntryRequest body
	) {
		return service.save(date, body);
	}

	@ExceptionHandler(JournalVaultNotConnectedException.class)
	public ResponseEntity<Map<String, String>> vaultNotConnected() {
		return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "vault_not_connected"));
	}
}
