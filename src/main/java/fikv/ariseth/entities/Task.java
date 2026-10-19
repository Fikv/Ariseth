package fikv.ariseth.entities;

import jakarta.persistence.*;

import java.time.LocalDate;

@Entity
@Table(name = "Task")
public class Task {

    @Id
    @GeneratedValue(strategy = GenerationType.SEQUENCE)
    Long id;

    String name;

    @Column(name = "task_stat_date")
    LocalDate taskStartDate;

    @Column(name = "task_end_date")
    LocalDate taskEndDate;

    Boolean repetitive = false;

    @ManyToOne
    @JoinColumn(name = "user_id", nullable = false)
    User userId;

}
