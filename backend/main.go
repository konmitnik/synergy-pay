package main

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"sort"
	"strings"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// Payment — начисление за обучение. Даты храним ISO-строками (ГГГГ-ММ-ДД):
// сравнение лексикографическое, часовые пояса не влияют на статус.
type Payment struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	Student   string    `gorm:"size:120;not null" json:"student"`
	GroupName string    `gorm:"size:40;column:group_name" json:"group"`
	Semester  string    `gorm:"size:40;not null;index" json:"semester"`
	Amount    int       `gorm:"not null" json:"amount"` // рубли, целые
	DueDate   string    `gorm:"size:10;not null;index" json:"dueDate"`
	PaidAt    *string   `gorm:"size:10" json:"paidAt"`
	Note      string    `gorm:"size:200" json:"note"`
	CreatedAt time.Time `json:"createdAt"`
	Status    string    `gorm:"-" json:"status"` // вычисляется, не хранится
}

type paymentIn struct {
	Student  string  `json:"student"`
	Group    string  `json:"group"`
	Semester string  `json:"semester"`
	Amount   int     `json:"amount"`
	DueDate  string  `json:"dueDate"`
	PaidAt   *string `json:"paidAt"`
	Note     string  `json:"note"`
}

type bucket struct {
	Count int `json:"count"`
	Sum   int `json:"sum"`
}

func today() string { return time.Now().Format("2006-01-02") }

func statusOf(p Payment) string {
	if p.PaidAt != nil && *p.PaidAt != "" {
		return "paid"
	}
	if p.DueDate < today() {
		return "overdue"
	}
	return "pending"
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func connect() *gorm.DB {
	dsn := fmt.Sprintf("host=%s port=%s user=%s password=%s dbname=%s sslmode=disable TimeZone=UTC",
		env("DB_HOST", "localhost"), env("DB_PORT", "5432"), env("DB_USER", "postgres"),
		env("DB_PASSWORD", "postgres"), env("DB_NAME", "synergy_pay"))
	var db *gorm.DB
	var err error
	for i := 1; i <= 10; i++ {
		db, err = gorm.Open(postgres.Open(dsn), &gorm.Config{})
		if err == nil {
			return db
		}
		log.Printf("БД недоступна (попытка %d/10): %v", i, err)
		time.Sleep(2 * time.Second)
	}
	log.Fatal("Не удалось подключиться к PostgreSQL. Проверьте DB_PASSWORD и что сервер запущен.")
	return nil
}

func seed(db *gorm.DB) {
	var n int64
	db.Model(&Payment{}).Count(&n)
	if n > 0 {
		return
	}
	p1, p2, p3 := "2026-08-20", "2026-08-28", "2026-09-01"
	rows := []Payment{
		{Student: "Анна Соколова", GroupName: "ИТ-211", Semester: "2026/27 · семестр 1", Amount: 40000, DueDate: "2026-09-01", PaidAt: &p1, Note: "оплата за семестр целиком"},
		{Student: "Игорь Ветров", GroupName: "ИТ-211", Semester: "2026/27 · семестр 1", Amount: 40000, DueDate: "2026-09-01", PaidAt: &p2},
		{Student: "Мария Ланская", GroupName: "ИТ-212", Semester: "2026/27 · семестр 1", Amount: 40000, DueDate: "2026-09-01", PaidAt: &p3},
		{Student: "Павел Орлов", GroupName: "ИТ-212", Semester: "2026/27 · семестр 1", Amount: 40000, DueDate: "2026-09-01", Note: "обещал оплатить до конца декабря"},
		{Student: "Анна Соколова", GroupName: "ИТ-211", Semester: "2026/27 · семестр 2", Amount: 40000, DueDate: "2027-02-01"},
		{Student: "Игорь Ветров", GroupName: "ИТ-211", Semester: "2026/27 · семестр 2", Amount: 40000, DueDate: "2027-02-01"},
		{Student: "Мария Ланская", GroupName: "ИТ-212", Semester: "2026/27 · семестр 2", Amount: 42500, DueDate: "2027-02-01", Note: "индивидуальный учебный план"},
		{Student: "Павел Орлов", GroupName: "ИТ-212", Semester: "2026/27 · семестр 2", Amount: 42500, DueDate: "2027-02-01"},
	}
	if err := db.Create(&rows).Error; err != nil {
		log.Fatal(err)
	}
	log.Printf("Добавлены демо-данные: %d записей (синтетические)", len(rows))
}

func (in paymentIn) validate() error {
	if strings.TrimSpace(in.Student) == "" {
		return fmt.Errorf("укажите ФИО студента")
	}
	if strings.TrimSpace(in.Semester) == "" {
		return fmt.Errorf("укажите семестр")
	}
	if in.Amount <= 0 || in.Amount > 10000000 {
		return fmt.Errorf("сумма должна быть от 1 до 10 000 000 ₽")
	}
	if _, err := time.Parse("2006-01-02", in.DueDate); err != nil {
		return fmt.Errorf("срок оплаты: ожидается дата ГГГГ-ММ-ДД")
	}
	if in.PaidAt != nil && *in.PaidAt != "" {
		if _, err := time.Parse("2006-01-02", *in.PaidAt); err != nil {
			return fmt.Errorf("дата оплаты: ожидается ГГГГ-ММ-ДД")
		}
	}
	return nil
}

func normalizePaid(p *string) *string {
	if p == nil || *p == "" {
		return nil
	}
	return p
}

func listPayments(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		q := db.Model(&Payment{})
		t := today()
		switch c.Query("status") {
		case "paid":
			q = q.Where("paid_at IS NOT NULL AND paid_at <> ''")
		case "overdue":
			q = q.Where("(paid_at IS NULL OR paid_at = '') AND due_date < ?", t)
		case "pending":
			q = q.Where("(paid_at IS NULL OR paid_at = '') AND due_date >= ?", t)
		}
		if s := c.Query("semester"); s != "" {
			q = q.Where("semester = ?", s)
		}
		if s := strings.TrimSpace(c.Query("q")); s != "" {
			like := "%" + s + "%"
			q = q.Where("student ILIKE ? OR group_name ILIKE ? OR note ILIKE ?", like, like, like)
		}
		sortCol := map[string]string{"dueDate": "due_date", "amount": "amount", "student": "student"}[c.DefaultQuery("sort", "dueDate")]
		if sortCol == "" {
			sortCol = "due_date"
		}
		dir := "ASC"
		if c.Query("dir") == "desc" {
			dir = "DESC"
		}
		rows := make([]Payment, 0)
		if err := q.Order(sortCol + " " + dir + ", id ASC").Find(&rows).Error; err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "ошибка чтения из БД"})
			return
		}
		for i := range rows {
			rows[i].Status = statusOf(rows[i])
		}
		c.JSON(http.StatusOK, rows)
	}
}

func createPayment(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var in paymentIn
		if err := c.ShouldBindJSON(&in); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "некорректный JSON"})
			return
		}
		if err := in.validate(); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		p := Payment{Student: strings.TrimSpace(in.Student), GroupName: strings.TrimSpace(in.Group),
			Semester: strings.TrimSpace(in.Semester), Amount: in.Amount, DueDate: in.DueDate,
			PaidAt: normalizePaid(in.PaidAt), Note: strings.TrimSpace(in.Note)}
		if err := db.Create(&p).Error; err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "не удалось сохранить запись"})
			return
		}
		p.Status = statusOf(p)
		c.JSON(http.StatusCreated, p)
	}
}

func updatePayment(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var p Payment
		if err := db.First(&p, "id = ?", c.Param("id")).Error; err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "запись не найдена"})
			return
		}
		var in paymentIn
		if err := c.ShouldBindJSON(&in); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "некорректный JSON"})
			return
		}
		if err := in.validate(); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		p.Student = strings.TrimSpace(in.Student)
		p.GroupName = strings.TrimSpace(in.Group)
		p.Semester = strings.TrimSpace(in.Semester)
		p.Amount = in.Amount
		p.DueDate = in.DueDate
		p.PaidAt = normalizePaid(in.PaidAt)
		p.Note = strings.TrimSpace(in.Note)
		if err := db.Save(&p).Error; err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "не удалось сохранить запись"})
			return
		}
		p.Status = statusOf(p)
		c.JSON(http.StatusOK, p)
	}
}

func deletePayment(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		res := db.Delete(&Payment{}, "id = ?", c.Param("id"))
		if res.Error != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "не удалось удалить запись"})
			return
		}
		if res.RowsAffected == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "запись не найдена"})
			return
		}
		c.Status(http.StatusNoContent)
	}
}

func summaryHandler(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		var rows []Payment
		if err := db.Find(&rows).Error; err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "ошибка чтения из БД"})
			return
		}
		var total, paid, pending, overdue bucket
		semSet := map[string]bool{}
		var nextDue *Payment
		for _, p := range rows {
			total.Count++
			total.Sum += p.Amount
			semSet[p.Semester] = true
			switch statusOf(p) {
			case "paid":
				paid.Count++
				paid.Sum += p.Amount
			case "overdue":
				overdue.Count++
				overdue.Sum += p.Amount
			default:
				pending.Count++
				pending.Sum += p.Amount
				if nextDue == nil || p.DueDate < nextDue.DueDate {
					cp := p
					nextDue = &cp
				}
			}
		}
		if nextDue != nil {
			nextDue.Status = statusOf(*nextDue)
		}
		semesters := make([]string, 0, len(semSet))
		for s := range semSet {
			semesters = append(semesters, s)
		}
		sort.Strings(semesters)
		share := 0
		if total.Sum > 0 {
			share = paid.Sum * 100 / total.Sum
		}
		c.JSON(http.StatusOK, gin.H{
			"total": total, "paid": paid, "pending": pending, "overdue": overdue,
			"paidShare": share, "semesters": semesters, "nextDue": nextDue, "today": today(),
		})
	}
}

func main() {
	db := connect()
	if err := db.AutoMigrate(&Payment{}); err != nil {
		log.Fatal("миграция: ", err)
	}
	seed(db)
	r := gin.Default()
	r.Use(cors.New(cors.Config{
		AllowOrigins: []string{"http://localhost:5173", "http://127.0.0.1:5173"},
		AllowMethods: []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowHeaders: []string{"Origin", "Content-Type"},
	}))
	api := r.Group("/api")
	api.GET("/health", func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"ok": true, "today": today()}) })
	api.GET("/payments", listPayments(db))
	api.POST("/payments", createPayment(db))
	api.PUT("/payments/:id", updatePayment(db))
	api.DELETE("/payments/:id", deletePayment(db))
	api.GET("/summary", summaryHandler(db))
	port := env("PORT", "8080")
	log.Printf("API запущен: http://localhost:%s/api", port)
	if err := r.Run(":" + port); err != nil {
		log.Fatal(err)
	}
}
