package fikv.ariseth.controllers;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import fikv.ariseth.dtos.LinkedNoteResponse;
import fikv.ariseth.dtos.NoteLinkRequest;
import fikv.ariseth.services.NoteLinkService;

@RestController
@RequestMapping("api/v1/days")
public class DayNotesController {

	private final NoteLinkService service;

	public DayNotesController(NoteLinkService service) {
		this.service = service;
	}

	/** note counts per day for planner dots: {"2026-12-03": 2} */
	@GetMapping("/notes")
	public Map<String, Integer> counts(
			@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
			@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to
	) {
		return service.dayCounts(from, to);
	}

	@GetMapping("/{date}/notes")
	public List<LinkedNoteResponse> notes(@PathVariable @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
		return service.dayNotes(date);
	}

	@PostMapping("/{date}/notes")
	public List<LinkedNoteResponse> link(
			@PathVariable @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
			@RequestBody NoteLinkRequest body
	) {
		return service.linkToDay(date, body.noteId());
	}

	@DeleteMapping("/{date}/notes")
	public List<LinkedNoteResponse> unlink(
			@PathVariable @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
			@RequestParam String path
	) {
		return service.unlinkFromDay(date, path);
	}
}
