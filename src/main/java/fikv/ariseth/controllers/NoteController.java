package fikv.ariseth.controllers;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import fikv.ariseth.dtos.NoteDetailResponse;
import fikv.ariseth.dtos.NoteSummaryResponse;
import fikv.ariseth.services.NoteService;

@RestController
@RequestMapping("api/v1/notes")
public class NoteController {

	private final NoteService noteService;

	public NoteController(NoteService noteService) {
		this.noteService = noteService;
	}

	@GetMapping
	public List<NoteSummaryResponse> list() {
		return noteService.listMine();
	}

	@GetMapping("/{id}")
	public NoteDetailResponse get(@PathVariable Long id) {
		return noteService.getMine(id);
	}
}
